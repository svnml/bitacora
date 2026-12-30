variable "equipos" {
  description = "Los equipos que usan el clúster y cuánto puede ocupar cada uno."
  type = map(object({
    memoria   = string
    pods      = optional(number, 10)
    seguridad = optional(string, "restricted")
  }))

  validation {
    condition     = alltrue([for nombre in keys(var.equipos) : can(regex("^[a-z][a-z0-9-]{1,30}$", nombre))])
    error_message = "El nombre de un equipo usa minúsculas, números y guiones, y empieza con una letra."
  }
}
