# Bitácora

A hands-on Kubernetes and DevOps study platform. Each lab pairs real, runnable manifests with an interactive page that explains them block by block, plus failures to provoke and diagnose. Content is in Spanish.

| Lab | Status |
|---|---|
| [Deployment](labs/deployment/README.md) | Ready |
| [DaemonSet](labs/daemonset/README.md) | Ready |
| [Observability](labs/observabilidad/README.md) | Ready |
| [Ingress with TLS](labs/ingress/README.md) | Ready |
| [CI/CD](labs/cicd/README.md) | Ready |
| [Queues and DLQ](labs/colas/README.md) (Go, SQS) | Ready |
| [StatefulSet and volumes](labs/statefulset/README.md) (Postgres, Secret, CronJob) | Ready |
| [Permissions and network](labs/seguridad/README.md) (RBAC, NetworkPolicy) | Ready |
| [Autoscaling](labs/autoescalado/README.md) (HPA, PDB, quota) | Ready |
| [GitOps](labs/gitops/README.md) (Argo CD, in-cluster Git server) | Ready |
| [Helm](labs/helm/README.md) (own chart, two environments, rollbacks) | Ready |
| [Terraform](labs/terraform/README.md) (own module, remote state, tests) | Ready |
| [Go API](labs/api/README.md) (Gin, PostgreSQL, concurrency) | Ready |
| [Backup and recovery](labs/recuperacion/README.md) (PostgreSQL point-in-time recovery) | Ready |
| [Logs and traces](labs/trazas/README.md) (OpenTelemetry, Loki, Tempo) | Ready |
| [Blind troubleshooting](labs/diagnostico/README.md) (12 random faults, hints, automatic check) | Ready |

## Run it

Web only (Node 22):

```bash
make dev
```

On a local three-node cluster (Docker, [k3d](https://k3d.io), kubectl):

```bash
make arriba   # create cluster, build image, deploy
make abrir    # http://localhost:8088
make desplegar LAB=daemonset        # deploy another lab
make desplegar LAB=observabilidad   # Prometheus and Grafana, watches the other two
make desplegar LAB=ingress          # HTTPS at https://bitacora.localhost:8443
make desplegar LAB=colas            # Go consumer with an SQS emulator
make cola ORDEN="enviar pedido 5"   # send orders; also: estado, devolver
make probar-colas                   # unit-test the Go consumer (Go 1.27)
make desplegar LAB=statefulset      # Postgres with a nightly backup
make desplegar LAB=seguridad        # RBAC and network policies
make desplegar LAB=autoescalado     # HPA under load
make desplegar LAB=gitops           # Argo CD syncing from a local Git repository
make caso                           # Break a small system at random and go find out why
make desplegar LAB=helm             # one chart, installed for staging and production
make desplegar LAB=terraform        # per-team namespaces, quotas and access
make desplegar LAB=api              # Gin and PostgreSQL, sells seats without overselling
make desplegar LAB=trazas           # follow one purchase across services with OpenTelemetry
make desplegar LAB=recuperacion     # destroy a database, bring it back to the second, measure the loss
make dormir LAB=gitops              # free memory without deleting anything; "make despertar" brings it back
make probar-api                     # test it against a real, temporary PostgreSQL
make probar-alertas                 # unit-test the alert rules, no cluster needed
make revisar                        # validate workflows, manifests, the Helm chart, Terraform and alert rules
make ci-local                       # run the GitHub Actions workflow locally with act
make abajo    # delete the cluster
```

## How it works

- `labs/<name>/manifests/` holds the manifests that are actually deployed.
- `labs/<name>/anotaciones.yaml` attaches an explanation to a YAML path such as `spec.template.spec.containers.0.livenessProbe`, to a Go function, a Terraform block, a SQL table, or a line of a shell script. The site resolves line numbers from the file itself, and a test fails if a path stops existing.
- `labs/<name>/README.md` is the study guide, readable here or on the site.
- `web/` is the React app. It is also the workload the Deployment lab runs.

## Authorship

Built with Claude Code as a study project: Claude wrote the code and guides under my direction, and I use them to practice and extend the labs. AI-assisted commits carry a `Co-Authored-By` line.
