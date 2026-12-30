# Con proveedores simulados no hace falta un clúster.
mock_provider "kubernetes" {}
mock_provider "random" {}

run "valores_por_defecto" {
  command = plan

  variables {
    equipos = { datos = { memoria = "128Mi" } }
  }

  assert {
    condition     = output.namespaces == { datos = "equipo-datos" }
    error_message = "El namespace debe llamarse equipo-<nombre>."
  }
}

run "rechaza_mayusculas" {
  command = plan

  variables {
    equipos = { Datos = { memoria = "128Mi" } }
  }

  expect_failures = [var.equipos]
}
