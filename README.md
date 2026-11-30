# ecommerce-app

**Summit Outfitters**: a demo storefront (frontend + Node.js API + Redis) delivered
to Amazon EKS with **GitHub Actions (CI)** and **Argo CD (CD, GitOps)**.

Infrastructure (VPC, EKS, AWS Load Balancer Controller, EBS CSI) lives in
[eks-production-platform](https://github.com/vinaysinghhata5-oss/eks-production-platform).

```mermaid
flowchart LR
  dev[Developer] -->|PR| ci[GitHub Actions CI]
  ci -->|test · hadolint · kubeconform · build · Trivy| ok{pass?}
  ok -->|merge to main| push[Push images to Docker Hub\nsha-xxxxxxx + SBOM + provenance]
  push --> bump[Commit new tag to k8s/overlays/dev]
  bump --> argo[Argo CD auto-sync]
  argo --> eks[(EKS: ecommerce-dev)]
  promote[promote workflow] -->|PR with dev tags| prod[k8s/overlays/prod]
  prod -->|manual sync| eksp[(EKS: ecommerce-prod)]
```

## Architecture

| Component | Image | Notes |
|---|---|---|
| frontend | `vinay9838/ecommerce-frontend` | nginx-unprivileged, static storefront, CSP headers |
| api | `vinay9838/ecommerce-api` | Node 22 / Express 5: products, cart, orders, `/metrics` |
| redis | `redis:7.4-alpine@sha256…` | carts + orders, AOF on a **5 GiB EBS gp3** volume |
| ingress | ALB (AWS LB Controller) | one ALB: `/api` → api, `/` → frontend |

Kubernetes hardening: Pod Security `restricted`, non-root high UIDs, read-only root FS,
dropped capabilities, seccomp, default-deny NetworkPolicies, PDBs, HPA, topology
spread across AZs, startup/readiness/liveness probes, `preStop` delay so the ALB
drains pods before they stop (zero 502s on rollout).

## Delivery flow

| Event | What happens |
|---|---|
| Pull request | unit tests, `npm audit`, hadolint, kubeconform, image build, **Trivy** (fails on fixable HIGH/CRITICAL). Nothing is pushed. |
| Merge to `main` | same checks, then push `sha-<commit>` + `latest` to Docker Hub with SBOM and provenance attestations, then CI commits the new tag to `k8s/overlays/dev`. |
| Argo CD (dev) | auto-sync + self-heal: deploys the commit, reverts manual `kubectl` drift. |
| Promote | Actions → **promote** pushes a branch (link in the job summary) copying dev's tags to prod. Merge, then sync `ecommerce-prod` in Argo CD. |
| Rollback | `git revert` the deploy commit (or Argo CD History → Rollback). |

Images are tagged by **commit SHA**, never deployed as `latest`, so every running pod
maps to an exact commit and rollbacks are deterministic.

## Setup

1. Docker Hub → Account settings → **Personal access tokens** → create one with *Read & Write*.
2. GitHub repo secret `DOCKERHUB_TOKEN` = that token (`gh secret set DOCKERHUB_TOKEN`).
   Repo variable `DOCKERHUB_USERNAME` = `vinay9838`.
3. Register the app in Argo CD (cluster from eks-production-platform):
   ```bash
   kubectl apply -f argocd/project.yaml -f argocd/ecommerce-dev.yaml
   ```

## Run locally

```bash
docker network create shop
docker run -d --name redis --network shop redis:7.4-alpine
docker build -t ecommerce-api services/api && docker run --rm --network shop -p 8080:8080 -e REDIS_URL=redis://redis:6379 ecommerce-api
cd services/api && npm ci && npm test        # unit tests (in-memory store)
```

## API

| Method | Path | |
|---|---|---|
| GET | `/api/products[?category=]` | catalogue |
| GET | `/api/cart/:cartId` | cart with totals |
| POST | `/api/cart/:cartId/items` | `{productId, quantity}` |
| DELETE | `/api/cart/:cartId/items/:productId` | remove line |
| POST | `/api/orders` | `{cartId, email}` → order, empties cart |
| GET | `/api/orders/:id` | order |
| GET | `/healthz` `/readyz` `/metrics` | liveness, readiness (Redis ping), Prometheus |
