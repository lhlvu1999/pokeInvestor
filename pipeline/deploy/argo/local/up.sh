#!/usr/bin/env bash
# Local Argo for the pipeline: a throwaway kind cluster on this machine.
#
#   ./up.sh            create the cluster, install Argo, build + load the image,
#                      apply the template and schedules
#   ./up.sh rebuild    rebuild the image and reload it into the cluster
#   ./up.sh down       delete the cluster
#
# Safety: this uses its OWN kubeconfig (~/.kube/poke-local.config) and never
# touches ~/.kube/config, so it cannot apply anything to another cluster.
# Always `export KUBECONFIG=~/.kube/poke-local.config` before kubectl/argo.
set -euo pipefail

CLUSTER=poke-local
NS=argo
ARGO_VERSION=v4.1.7
IMAGE=poke-pipeline:local
HERE="$(cd "$(dirname "$0")" && pwd)"
ARGO_DIR="$HERE/.."
PIPELINE_DIR="$HERE/../../.."
ENV_FILE="$PIPELINE_DIR/../.env"
export KUBECONFIG="$HOME/.kube/poke-local.config"

build_and_load() {
  docker build -t "$IMAGE" "$PIPELINE_DIR"
  kind load docker-image "$IMAGE" --name "$CLUSTER"
}

if [[ "${1:-}" == "down" ]]; then
  kind delete cluster --name "$CLUSTER"
  rm -f "$KUBECONFIG"
  exit 0
fi

if [[ "${1:-}" == "rebuild" ]]; then
  build_and_load
  exit 0
fi

# 1. Cluster (own kubeconfig file).
if ! kind get clusters | grep -qx "$CLUSTER"; then
  kind create cluster --name "$CLUSTER" --kubeconfig "$KUBECONFIG"
else
  kind export kubeconfig --name "$CLUSTER" --kubeconfig "$KUBECONFIG"
fi
kubectl config use-context "kind-$CLUSTER" >/dev/null

# 2. Argo Workflows (official release manifest).
kubectl get ns "$NS" >/dev/null 2>&1 || kubectl create ns "$NS"
kubectl apply --server-side --force-conflicts -n "$NS" -f \
  "https://github.com/argoproj/argo-workflows/releases/download/$ARGO_VERSION/install.yaml"
# Local convenience: plain http and no login on the UI. Never do this on a
# cluster other people can reach.
kubectl patch deployment argo-server -n "$NS" --type=json -p='[
  {"op":"replace","path":"/spec/template/spec/containers/0/args","value":["server","--auth-mode=server","--secure=false"]},
  {"op":"replace","path":"/spec/template/spec/containers/0/readinessProbe/httpGet/scheme","value":"HTTP"}
]'
kubectl rollout status deployment/workflow-controller -n "$NS" --timeout=180s
kubectl rollout status deployment/argo-server -n "$NS" --timeout=180s

# 3. The service account the WorkflowTemplate runs as.
kubectl apply -n "$NS" -f - <<'YAML'
apiVersion: v1
kind: ServiceAccount
metadata: {name: argo-workflow}
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata: {name: argo-workflow}
rules:
  - apiGroups: ["argoproj.io"]
    resources: ["workflowtaskresults"]
    verbs: ["create", "patch"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata: {name: argo-workflow}
roleRef: {apiGroup: rbac.authorization.k8s.io, kind: Role, name: argo-workflow}
subjects: [{kind: ServiceAccount, name: argo-workflow}]
YAML

# 4. Image, built here and loaded straight into the cluster (no registry).
build_and_load

# 5. Secret: the app's local database, reached from inside the cluster through
#    Docker Desktop's host alias. Values come from .env and are never printed.
DB_URL="$(grep -E '^DATABASE_URL=' "$ENV_FILE" | cut -d= -f2- \
  | sed -E 's#@(localhost|127\.0\.0\.1)([:/])#@host.docker.internal\2#')"
args=(--from-literal=DATABASE_URL="$DB_URL")
# Optional extras, only when present in .env.
for k in ALERT_WEBHOOK_URL CRON_TOKEN; do
  v="$(grep -E "^$k=" "$ENV_FILE" | cut -d= -f2- || true)"
  [[ -n "$v" ]] && args+=(--from-literal="$k=$v")
done
# LLM for `insights`: the settings from .env, with localhost swapped for the host
# alias (the cluster cannot reach your machine's localhost). A local model needs no
# real key, so a placeholder is set; your own key is never copied.
LLM_BASE="$(grep -E '^OPENAI_BASE_URL=' "$ENV_FILE" | cut -d= -f2- \
  | sed -E 's#//(localhost|127\.0\.0\.1)([:/])#//host.docker.internal\2#' || true)"
if [[ -n "$LLM_BASE" ]]; then
  args+=(--from-literal="OPENAI_BASE_URL=$LLM_BASE" --from-literal="OPENAI_API_KEY=local-llm")
  for k in LLM_MODEL LLM_TEMPERATURE LLM_TIMEOUT_SEC LLM_CONTEXT_TOKENS LLM_MAX_OUTPUT_TOKENS; do
    v="$(grep -E "^$k=" "$ENV_FILE" | cut -d= -f2- || true)"
    [[ -n "$v" ]] && args+=(--from-literal="$k=$v")
  done
fi
kubectl create secret generic poke-pipeline -n "$NS" "${args[@]}" \
  --dry-run=client -o yaml | kubectl apply -f -

# 6. Template + schedules. The committed template names a registry image;
#    point only the local copy at the image we just loaded.
sed "s#ghcr.io/your-org/poke-pipeline:latest#$IMAGE#" "$ARGO_DIR/workflowtemplate.yaml" \
  | kubectl apply -n "$NS" -f -
# One saved task per phase (poke-task-*): submit by name, nothing to type.
kubectl apply -n "$NS" -f "$ARGO_DIR/tasks.yaml"
# Argo 4 replaced `spec.schedule: "x"` with `spec.schedules: ["x"]`; convert in
# the local copy only so the committed files keep working on older clusters.
for f in "$ARGO_DIR"/cronworkflow-*.yaml; do
  sed -E 's/^  schedule: ("[^"]*")/  schedules: [\1]/' "$f" | kubectl apply -n "$NS" -f -
done

# Schedules that need something not guaranteed here start suspended (resume with
# `argo -n argo cron resume <name>`): insights needs your LLM running (Ollama on
# this machine: start it first, or every run fails), refresh-prices needs the app's
# CRON_TOKEN and a reachable APP_URL.
kubectl -n "$NS" patch cronworkflow poke-pipeline-insights --type=merge -p '{"spec":{"suspend":true}}'
kubectl -n "$NS" patch cronworkflow poke-pipeline-refresh-prices --type=merge -p '{"spec":{"suspend":true}}'

cat <<MSG

Local Argo is up.
  export KUBECONFIG=$KUBECONFIG
  kubectl -n $NS port-forward svc/argo-server 2746:2746   # UI: http://localhost:2746
  argo -n $NS submit --from workflowtemplate/poke-pipeline -p phase=discover --watch
MSG
