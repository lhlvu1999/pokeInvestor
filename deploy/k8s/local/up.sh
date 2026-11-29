#!/usr/bin/env bash
# The web app in the local kind cluster, shown in Argo CD.
#
#   ./up.sh         install Argo CD, build + load the app image, create the app's
#                   secret and register the Application
#   ./up.sh image   rebuild the app image and restart the app
#   ./up.sh down    remove the Application, the app and Argo CD
#
# Needs the cluster from pipeline/deploy/argo/local/up.sh (Argo Workflows + the secret
# the pipeline jobs read). Uses its own kubeconfig
# (~/.kube/poke-local.config) and never touches ~/.kube/config.
# Run `npm run db:migrate` against your database as usual: the image has no migrator.
set -euo pipefail

CLUSTER=poke-local
ARGOCD_VERSION=v3.6.3
IMAGE=poke-investor:local
APP_NS=poke-app
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$HERE/../../.."
ENV_FILE="$ROOT/.env"
export KUBECONFIG="$HOME/.kube/poke-local.config"

if ! kind get clusters | grep -qx "$CLUSTER"; then
  echo "No '$CLUSTER' cluster. Create it first: pipeline/deploy/argo/local/up.sh" >&2
  exit 1
fi
kind export kubeconfig --name "$CLUSTER" --kubeconfig "$KUBECONFIG" >/dev/null 2>&1
kubectl config use-context "kind-$CLUSTER" >/dev/null

build_and_load() {
  docker build -t "$IMAGE" "$ROOT"
  kind load docker-image "$IMAGE" --name "$CLUSTER"
}

case "${1:-}" in
  down)
    kubectl -n argocd delete application poke-investor --ignore-not-found --wait=true
    kubectl delete ns "$APP_NS" --ignore-not-found
    kubectl delete ns argocd --ignore-not-found
    exit 0
    ;;
  image)
    build_and_load
    kubectl -n "$APP_NS" rollout restart deployment/poke-investor
    exit 0
    ;;
esac

# 1. Argo CD (official release manifest). Plain http and no login on its UI: local
#    only, reached through a port-forward. Never do this on a shared cluster.
kubectl get ns argocd >/dev/null 2>&1 || kubectl create ns argocd
kubectl apply --server-side --force-conflicts -n argocd -f \
  "https://raw.githubusercontent.com/argoproj/argo-cd/$ARGOCD_VERSION/manifests/install.yaml"
kubectl -n argocd patch configmap argocd-cmd-params-cm --type=merge \
  -p '{"data":{"server.insecure":"true","server.disable.auth":"true"}}'
kubectl -n argocd rollout restart deployment/argocd-server
kubectl -n argocd rollout status deployment/argocd-server --timeout=240s
kubectl -n argocd rollout status deployment/argocd-repo-server --timeout=240s
kubectl -n argocd rollout status statefulset/argocd-application-controller --timeout=240s

# 2. The app image, built here and loaded straight into the cluster (no registry).
build_and_load

# 3. The app's secret: your local database, reached from inside the cluster through
#    Docker Desktop's host alias. The value comes from .env and is never printed.
DB_URL="$(grep -E '^DATABASE_URL=' "$ENV_FILE" | cut -d= -f2- \
  | sed -E 's#@(localhost|127\.0\.0\.1)([:/])#@host.docker.internal\2#')"
kubectl get ns "$APP_NS" >/dev/null 2>&1 || kubectl create ns "$APP_NS"
kubectl create secret generic poke-investor -n "$APP_NS" \
  --from-literal=DATABASE_URL="$DB_URL" --dry-run=client -o yaml | kubectl apply -f -

# 4. Register with Argo CD: the web app, and the pipeline's Argo Workflows resources
#    (so the schedules and their runs show up in the same UI).
kubectl apply -f "$ROOT/deploy/argocd/application.yaml"
kubectl apply -f "$ROOT/deploy/argocd/pipeline.yaml"

cat <<MSG

Argo CD is up.
  export KUBECONFIG=$KUBECONFIG
  kubectl -n argocd port-forward svc/argocd-server 8080:80    # UI: http://localhost:8080
  kubectl -n $APP_NS port-forward svc/poke-investor 3001:3000   # the app: http://localhost:3001
MSG
