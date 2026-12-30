output "namespace" {
  value = kubernetes_namespace_v1.equipo.metadata[0].name
}
