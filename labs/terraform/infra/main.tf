module "equipo" {
  source   = "./modulos/equipo"
  for_each = var.equipos

  nombre    = each.key
  memoria   = each.value.memoria
  pods      = each.value.pods
  seguridad = each.value.seguridad
}
