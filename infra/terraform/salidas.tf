output "region" {
  value = var.region
}

output "ip_publica" {
  description = "A esta dirección debe apuntar el dominio (SITIO)."
  value       = huaweicloud_vpc_eip.web.address
}

output "imagen" {
  description = "IMAGEN en el .env del servidor."
  value       = huaweicloud_swr_repository.web.path
}

output "base_de_datos" {
  description = "DB_HOST en el .env del servidor: por IP con verify-ca o por nombre con verify-full."
  value = {
    ip      = huaweicloud_rds_instance.base.private_ips[0]
    nombres = huaweicloud_rds_instance.base.private_dns_names
  }
}

output "bucket" {
  value = huaweicloud_obs_bucket.modelos.bucket
}
