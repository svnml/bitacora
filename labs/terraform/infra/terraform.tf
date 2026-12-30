terraform {
  required_version = ">= 1.11"

  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 3.6"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.9"
    }
  }

  # El estado vive en un Secret del clúster. En AWS sería un bucket de S3.
  backend "kubernetes" {
    namespace      = "terraform"
    secret_suffix  = "equipos"
    config_path    = "~/.kube/config"
    config_context = "k3d-bitacora"
  }
}

provider "kubernetes" {
  config_path    = "~/.kube/config"
  config_context = "k3d-bitacora"
}
