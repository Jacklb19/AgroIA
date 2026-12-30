variable "region" {
  description = "Región de Huawei Cloud. Todo el despliegue vive en una sola."
  type        = string
  default     = "sa-brazil-1"
}

variable "nombre" {
  description = "Prefijo de los recursos."
  type        = string
  default     = "alpa-demo"
}

variable "origenes_ssh" {
  description = "Direcciones que pueden entrar por SSH, en formato CIDR: la de quien administra y, si se usa, la de CodeArts Deploy (159.138.214.24/32 en sa-brazil-1)."
  type        = list(string)

  validation {
    condition     = length(var.origenes_ssh) > 0 && alltrue([for c in var.origenes_ssh : try(cidrhost(c, 0) != "" && tonumber(split("/", c)[1]) >= 24, false)])
    error_message = "Cada origen debe ser una red pequeña (/24 o menor). El puerto 22 nunca se abre a Internet."
  }
}

variable "clave_publica_ssh" {
  description = "Clave pública (RSA) con la que se entra al servidor."
  type        = string
}

variable "servidor" {
  description = "Tamaño de la ECS."
  type        = object({ cpu = number, memoria_gb = number, disco_gb = number })
  default     = { cpu = 2, memoria_gb = 4, disco_gb = 40 }
}

variable "base" {
  description = "Versión y tamaño de PostgreSQL. El disco es múltiplo de 10, desde 40."
  type        = object({ version = string, cpu = number, memoria_gb = number, disco_gb = number })
  default     = { version = "16", cpu = 2, memoria_gb = 4, disco_gb = 40 }
}

variable "clave_base" {
  description = "Contraseña del administrador de PostgreSQL (root). Se pasa en TF_VAR_clave_base y queda en el estado."
  type        = string
  sensitive   = true
}

variable "organizacion_swr" {
  description = "Organización del registro de imágenes. El nombre es único en la región."
  type        = string
}

variable "bucket" {
  description = "Bucket de OBS para intercambiar datos y resultados con ModelArts. El nombre es único en todo Huawei Cloud."
  type        = string
}
