resource "kubernetes_namespace_v1" "equipo" {
  metadata {
    name = "equipo-${var.nombre}"
    labels = {
      "pod-security.kubernetes.io/enforce" = var.seguridad
      "app.kubernetes.io/managed-by"       = "terraform"
    }
  }
}

locals {
  namespace = kubernetes_namespace_v1.equipo.metadata[0].name
}

resource "kubernetes_resource_quota_v1" "cuota" {
  metadata {
    name      = "cuota"
    namespace = local.namespace
  }
  spec {
    hard = {
      "limits.memory" = var.memoria
      pods            = var.pods
    }
  }
}

resource "kubernetes_limit_range_v1" "limites" {
  metadata {
    name      = "limites"
    namespace = local.namespace
  }
  spec {
    limit {
      type            = "Container"
      default         = { memory = "64Mi" }
      default_request = { cpu = "10m", memory = "32Mi" }
    }
  }
}

resource "kubernetes_role_binding_v1" "editores" {
  metadata {
    name      = "editores"
    namespace = local.namespace
  }
  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "ClusterRole"
    name      = "edit"
  }
  subject {
    api_group = "rbac.authorization.k8s.io"
    kind      = "Group"
    name      = "equipo-${var.nombre}"
  }
}

resource "kubernetes_network_policy_v1" "negar_entrada" {
  metadata {
    name      = "negar-entrada"
    namespace = local.namespace
  }
  spec {
    pod_selector {}
    policy_types = ["Ingress"]
  }
}

resource "random_password" "clave" {
  length  = 24
  special = false
}

resource "kubernetes_secret_v1" "base" {
  metadata {
    name      = "base"
    namespace = local.namespace
  }
  data = {
    clave = random_password.clave.result
  }
}
