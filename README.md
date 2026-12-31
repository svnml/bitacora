# Bitácora

A hands-on Kubernetes and DevOps study platform: 16 labs that run on a laptop, break on purpose, and explain themselves. The guides and the site are in Spanish.

**[Try it in your browser](https://svnml.github.io/bitacora/)**. The simulators, guides and annotated code work there; the labs themselves run on your machine.

![A distributed trace in the simulator: the slow part is waiting for a database connection, not the query](docs/simulador.webp)

Each lab has the same parts:

- **Real manifests and code**, deployed to a local three-node cluster.
- **An interactive simulator** of the concept, driven by clicks, the keyboard or a terminal.
- **The code explained block by block**, including what goes wrong without each block.
- **Failures to provoke and diagnose.** The outputs in the guides come from actually breaking the cluster.
- **Interview questions** and an optional exercise with its solution.

![A shell script explained block by block](docs/codigo.webp)

## Labs

| Area | Lab | What it covers |
|---|---|---|
| Kubernetes | [Deployment](labs/deployment/README.md) | Replicas, rolling updates, probes |
| | [DaemonSet](labs/daemonset/README.md) | One agent per node, taints |
| | [StatefulSet](labs/statefulset/README.md) | PostgreSQL, volumes, Secret, nightly CronJob |
| | [Autoscaling](labs/autoescalado/README.md) | HPA, PodDisruptionBudget, quotas |
| | [Permissions and network](labs/seguridad/README.md) | RBAC, NetworkPolicy, Pod Security |
| | [Ingress with TLS](labs/ingress/README.md) | Traefik, cert-manager |
| | [Helm](labs/helm/README.md) | Own chart, two environments, rollbacks |
| | [GitOps](labs/gitops/README.md) | Argo CD with an in-cluster Git server |
| | [Blind troubleshooting](labs/diagnostico/README.md) | 12 random faults, with hints and an automatic check |
| Delivery | [CI/CD](labs/cicd/README.md) | GitHub Actions, image scanning, a throwaway test cluster |
| | [Terraform](labs/terraform/README.md) | Own module, remote state, tests |
| Backend | [Go API](labs/api/README.md) | Gin, PostgreSQL, idempotency, concurrency |
| | [Queues and DLQ](labs/colas/README.md) | Go consumer, SQS, retries |
| Reliability | [Observability](labs/observabilidad/README.md) | Prometheus, Grafana, tested alert rules |
| | [Logs and traces](labs/trazas/README.md) | OpenTelemetry, Loki, Tempo |
| | [Backup and recovery](labs/recuperacion/README.md) | PostgreSQL point-in-time recovery |

Some of what the failures show, measured on the cluster:

- A read-then-write seat counter sold **60 tickets for a 20-seat room**, with no error anywhere. One atomic `UPDATE` fixed it.
- Rolling out without a shutdown pause dropped **48 requests**. With a 5-second pause, **0 of 6,595**.
- After an accidental `DELETE`, the database came back in **14 seconds, losing 6 seconds of writes**.

## Run it

The site alone needs Node 22:

```bash
make dev        # http://localhost:5173
```

The labs need Docker, [k3d](https://k3d.io), kubectl, Node 22, `make` and `openssl`, on Linux x86-64:

```bash
make arriba                  # create the cluster, build the site, deploy it
make abrir                   # http://localhost:8088
make desplegar LAB=api       # deploy another lab; each guide explains the rest
make ayuda                   # every command
make abajo                   # delete the cluster
```

The Terraform lab also needs Terraform 1.17. Go 1.27 is needed to run the Go tests, and makes the API image lighter to build.

**Memory.** With 4 GB for Docker, not all labs fit at once, and the cluster stops responding when it runs out. `make dormir LAB=gitops` stops a lab without deleting anything, and `make despertar LAB=gitops` brings it back.

Everything runs locally and nothing needs a cloud account. These are study labs, not production templates: for example, Grafana has no login, and the backups live on the same machine as the database. Each guide says what would change in production.

## Checks

```bash
make test            # site, simulators, and explanations
make probar-api      # Go API against a real, temporary PostgreSQL
make probar-colas    # Go consumer
make probar-alertas  # Prometheus alert rules
make revisar         # workflows, manifests, Helm chart, Terraform and alert rules
make ci-local        # the whole GitHub Actions workflow, with act
```

## How it works

- `labs/<name>/` holds what is actually deployed, plus `README.md`, the study guide.
- `labs/<name>/anotaciones.yaml` attaches each explanation to a YAML path, a Go function, a Terraform block, a SQL table or a line of a shell script. The site finds the line numbers in the file itself, and a test fails if the target stops existing, so the explanations cannot silently drift from the code.
- `web/` is the React app. It is also the workload that the Deployment lab runs.
- `cluster/` holds the k3d configuration and the scripts behind `make`.

Secrets are generated at random when a lab is deployed, and live only in the cluster.

## Authorship

Built with Claude Code as a study project: Claude wrote the code and guides under my direction, and I use them to practice and extend the labs. AI-assisted commits carry a `Co-Authored-By` line.

## License

[MIT](LICENSE)
