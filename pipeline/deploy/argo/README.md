# Argo deployment

Schedules the Python pipeline as three independent `CronWorkflow` resources.
Each phase has its own schedule so a slow `insights` run doesn't delay
`discover`.

## Files

| File                                    | What it is                                                |
| --------------------------------------- | --------------------------------------------------------- |
| `workflowtemplate.yaml`                 | Parameterized template — image + env + retry policy       |
| `cronworkflow-backfill.yaml`            | every 30 min — processes newly-added sources              |
| `cronworkflow-discover.yaml`            | hourly                                                    |
| `cronworkflow-transcripts.yaml`         | every 15 min                                              |
| `cronworkflow-insights.yaml`            | every 30 min                                              |
| `cronworkflow-refresh-prices.yaml`      | daily 01:00 UTC — asks the web app to refresh market prices for what you hold (before the alerts) |
| `cronworkflow-watchlist-alerts.yaml`    | daily 02:00 UTC — buy-target, sell-target, price-floor and opt-in "usual low point" alerts via webhook |
| `cronworkflow-weekly-digest.yaml`       | Mondays 02:00 UTC — one weekly summary message via webhook (read-only) |
| `cronworkflow-catalog-sync.yaml`        | daily 21:00 UTC — Pokémon sets, sealed prices, set totals; links held items |
| `tasks.yaml`                            | One saved task per phase (`poke-task-*`) for one-name manual runs |
| `secret.example.yaml`                   | Template — never commit a populated copy                  |

## Run it locally

`local/up.sh` builds a throwaway [kind](https://kind.sigs.k8s.io) cluster, installs
Argo Workflows, builds the image (no registry needed) and applies everything here
against your local Postgres (`host.docker.internal`, read from `.env`). It uses its own
kubeconfig, `~/.kube/poke-local.config`, and never touches `~/.kube/config`.

```bash
./local/up.sh            # create / update
./local/up.sh rebuild    # rebuild + reload the image after code changes
./local/up.sh down       # delete the cluster
export KUBECONFIG=~/.kube/poke-local.config
kubectl -n argo port-forward svc/argo-server 2746:2746   # UI at http://localhost:2746
argo -n argo submit --from workflowtemplate/poke-pipeline -p phase=discover --watch
```

Needs Docker Desktop, `kind`, `kubectl` and the `argo` CLI. `insights` and `refresh-prices`
start suspended (an LLM and the app's `CRON_TOKEN` are not reachable from the cluster by
default); resume with `argo -n argo cron resume <name>`. Argo 4 renamed `spec.schedule` to
`spec.schedules`; the script converts it in the local copy only.

## Prerequisites

- Argo Workflows installed in the target namespace
- A `ServiceAccount` named `argo-workflow` (or edit
  `workflowtemplate.yaml#spec.serviceAccountName`)
- The pipeline image pushed to a registry the cluster can pull from. The
  template currently references `ghcr.io/your-org/poke-pipeline:latest` —
  update before applying.

## Build & push the image

From `pipeline/`:

```bash
docker buildx build \
  --platform linux/amd64 \
  --tag ghcr.io/your-org/poke-pipeline:$(git rev-parse --short HEAD) \
  --tag ghcr.io/your-org/poke-pipeline:latest \
  --push \
  .
```

## Apply

```bash
# Create the secret first (don't apply secret.example.yaml directly).
kubectl create secret generic poke-pipeline \
  --from-literal=DATABASE_URL="postgres://…" \
  --from-literal=OPENAI_API_KEY="sk-…"

# Apply the template, then the schedules.
kubectl apply -f workflowtemplate.yaml
kubectl apply -f cronworkflow-backfill.yaml
kubectl apply -f cronworkflow-discover.yaml
kubectl apply -f cronworkflow-transcripts.yaml
kubectl apply -f cronworkflow-insights.yaml
kubectl apply -f cronworkflow-refresh-prices.yaml
kubectl apply -f cronworkflow-watchlist-alerts.yaml
kubectl apply -f cronworkflow-weekly-digest.yaml
kubectl apply -f cronworkflow-catalog-sync.yaml
```

## Trigger manually

Each task is saved as its own template (`tasks.yaml`, applied with the rest), so a run
is one name and nothing to type:

```bash
argo submit --from workflowtemplate/poke-task-catalog-sync --watch
```

In the Argo UI: Workflow Templates → pick the task → Submit. The tasks are
`poke-task-` + `backfill`, `discover`, `transcripts`, `insights`, `watchlist-alerts`,
`weekly-digest`, `refresh-prices`, `catalog-sync` and `catalog-backfill` (the one-off
history load, about 50 minutes). To add one, copy a block in `tasks.yaml`. They only
wrap the shared `poke-pipeline` template, so the image and settings stay in one place.

Other ways to start the same work:

```bash
# Any phase by name, e.g. one without a saved task.
argo submit --from workflowtemplate/poke-pipeline -p phase=insights

# Or trigger a CronWorkflow's underlying template:
argo cron get poke-pipeline-discover
argo submit --from cronwf/poke-pipeline-discover
```

## Seeing it in Argo CD

`kustomization.yaml` groups the template, the saved tasks and the schedules, so
`kubectl apply -k .` applies them all (the secret is not in it). For the local kind
cluster, `../argo-overlays/local` adds what `local/up.sh` does with `sed` (the local
image, Argo 4's `schedules` field, `insights` and `refresh-prices` suspended), and
`deploy/argocd/pipeline.yaml` registers that overlay as an Argo CD application. The
schedules, the runs they start and those runs' pods then show in the Argo CD UI, and a
failed run turns red. Argo CD manages only these definitions: runs and logs stay in
the Argo Workflows UI, and `argo cron suspend|resume` still works (Argo CD ignores
`spec.suspend`). Another cluster needs its own overlay.

By default Argo CD reads GitHub's `main`. To deploy from the files on your machine
instead, including uncommitted changes, run `deploy/k8s/local/up.sh use-local`: a small
read-only Git server in the cluster then holds a snapshot of your working folder.
Re-publish it after editing with `deploy/k8s/local/up.sh push`, and go back with
`use-github`. (The server keeps its repo in memory only, so after a restart run
`use-local` again.)

## Failure alerts

Every run, scheduled or started from a saved task, ends with an exit handler. When the
run did not succeed it runs `poke-pipeline notify-failure`, which posts one short
message (which run, why, and the `argo logs` command) to `ALERT_WEBHOOK_URL`, the same
webhook the other alerts use. With no webhook set it does nothing, and it never makes a
run fail. A successful run sends nothing. A schedule that keeps failing alerts on each
run (`transcripts` is every 15 minutes), so fix or suspend it
(`argo -n argo cron suspend <name>`).

## The LLM for `insights`

The pods pass `OPENAI_BASE_URL`, `LLM_MODEL`, `LLM_TEMPERATURE`, `LLM_TIMEOUT_SEC`,
`LLM_CONTEXT_TOKENS` and `LLM_MAX_OUTPUT_TOKENS` from the `poke-pipeline` secret (all
optional; leave a key out for the pipeline's default). For a local Ollama, the address
must be one the cluster can reach: `local/up.sh` copies them from `.env` and swaps
`localhost` for `host.docker.internal`, and sets a placeholder key (a local model needs
none). Argo only runs the job; it does not start or watch Ollama, so start it first.

## Resource sizing

Defaults in `workflowtemplate.yaml`:

| Phase        | Typical runtime         | Why                                  |
| ------------ | ----------------------- | ------------------------------------ |
| backfill     | <2s per new source      | One flat HTTP per channel; bounded by `backfill_max_videos`. Skips already-backfilled sources. |
| discover     | seconds                 | RSS fetch per channel, cheap         |
| transcripts  | ~1s/video               | Network-bound on YouTube responses   |
| insights     | seconds–minutes/video   | LLM call dominates; budget for cost  |
| watchlist-alerts | seconds             | A few SQL queries plus at most three webhook POSTs (buy targets, the opt-in "usual low point" alerts which fire once per product, and sell targets for items you hold) |
| refresh-prices | under a minute | One authenticated call to the web app, which then makes ~1 eBay request per held item (about 130 for your portfolio, well inside eBay's 5,000 a day). It needs `APP_URL` and `CRON_TOKEN` in the secret; see the main README. |
| weekly-digest | seconds             | A few SQL reads and one webhook POST a week. Read-only: it never writes to the database. |
| catalog-sync | ~10s a day; ~10 min the first time | One 4 MB archive file a day. The first run also reads ~690 set product lists, 0.25s apart, from a hobby-run site, so keep it polite and don't schedule it more often than daily. It then links the items you hold to their catalogue product when there is one clear, price-checked match, fills missing images, matches graded slabs to their catalogue card and keeps that card's raw price; it never overrides a link, skip or unlink you made. |
| catalog-backfill (manual) | ~50 min, once | Loads price history from the daily archive, one ~4 MB file at a time with a pause between. Not scheduled: run it once by hand (`uv run poke-pipeline catalog-backfill`). It skips days already stored, so it can be stopped and resumed. |

If insights runs frequently exceed memory, raise the `limits.memory` — the
extractor holds one transcript in RAM at a time but token counts vary.

## Concurrency

`concurrencyPolicy: Forbid` on every CronWorkflow prevents a slow run from
stampeding the next scheduled execution. Combined with each phase's
idempotent design (upserts, "skip if already done" SELECTs), missed runs
recover automatically on the next tick.

## Observability

`argo logs <workflow-name>` for stderr from the CLI (the pipeline logs to
stderr via Python's logging). Use Argo's archive feature for long-term
retention; the WorkflowTemplate already sets `ttlStrategy` to purge succeeded
pods after a day and keep failures for a week.
