output "namespaces" {
  description = "El namespace de cada equipo."
  value       = { for nombre, equipo in module.equipo : nombre => equipo.namespace }
}
