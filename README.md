# ecommerce-app

**Summit Outfitters**: a demo storefront (frontend + Node.js API + Redis) delivered
to Amazon EKS with **GitHub Actions (CI)** and **Argo CD (CD, GitOps)**.

This repo is **application code only**. Deployment state lives elsewhere:

| Repo | Owns |
|---|---|
| **ecommerce-app** (this) | source, Dockerfiles, tests, image builds to Docker Hub |
| [ecommerce-gitops](https://github.com/vinaysinghhata5-oss/ecommerce-gitops) | Kubernetes manifests per environment, Argo CD apps, promotion |
| [eks-production-platform](https://github.com/vinaysinghhata5-oss/eks-production-platform) | VPC, EKS, AWS Load Balancer Controller, EBS CSI |

```mermaid
flowchart LR
  dev[Developer] -->|PR| ci[GitHub Actions CI]
  ci -->|test · hadolint · kubeconform · build · Trivy| ok{pass?}
  ok -->|merge to main| push[Push images to Docker Hub\nsha-xxxxxxx + SBOM + provenance]
  push --> bump[Commit new tag to ecommerce-gitops\napps/ecommerce/overlays/dev]
  bump --> argo[Argo CD auto-sync]
  argo --> eks[(EKS: ecommerce-dev)]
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
| Pull request | unit tests, `npm audit`, hadolint, image build, **Trivy** (fails on fixable HIGH/CRITICAL). Nothing is pushed. |
| Merge to `main` | same checks, then push `sha-<commit>` + `latest` to Docker Hub (SBOM + provenance), then commit the new tag to **ecommerce-gitops** using a write-scoped SSH deploy key. |
| Deploy, promote, roll back | happen in [ecommerce-gitops](https://github.com/vinaysinghhata5-oss/ecommerce-gitops). |

Images are tagged by **commit SHA**; the GitOps repo rejects mutable tags, so every
running pod maps to an exact commit here.

## Setup

1. Docker Hub → Account settings → **Personal access tokens** → create one with *Read & Write*.
2. GitHub repo secret `DOCKERHUB_TOKEN` = that token (`gh secret set DOCKERHUB_TOKEN`).
   Repo variable `DOCKERHUB_USERNAME` = `vinay9838`.
3. Secret `GITOPS_DEPLOY_KEY` = private half of an SSH deploy key whose public half
   is a **write** deploy key on ecommerce-gitops.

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
