# Demo de Alpa en Huawei Cloud: navegador → HTTPS en la ECS → PostgreSQL privado en RDS.
# Las claves de acceso van en HW_ACCESS_KEY y HW_SECRET_KEY. Guía: docs/alpa/despliegue.md
terraform {
  required_version = ">= 1.9"
  required_providers {
    huaweicloud = {
      source  = "huaweicloud/huaweicloud"
      version = "1.103.0"
    }
  }
}

provider "huaweicloud" {
  region = var.region
}

data "huaweicloud_availability_zones" "zonas" {}

locals {
  zona      = data.huaweicloud_availability_zones.zonas.names[0]
  etiquetas = { proyecto = var.nombre }
}

# ── Red ──────────────────────────────────────────────────────────────

resource "huaweicloud_vpc" "red" {
  name = var.nombre
  cidr = "192.168.0.0/16"
  tags = local.etiquetas
}

resource "huaweicloud_vpc_subnet" "red" {
  name       = var.nombre
  vpc_id     = huaweicloud_vpc.red.id
  cidr       = "192.168.10.0/24"
  gateway_ip = "192.168.10.1"
}

resource "huaweicloud_networking_secgroup" "web" {
  name        = "${var.nombre}-web"
  description = "HTTPS para todos; SSH solo para quien administra"
}

resource "huaweicloud_networking_secgroup" "base" {
  name        = "${var.nombre}-base"
  description = "PostgreSQL solo desde el servidor web"
}

resource "huaweicloud_networking_secgroup_rule" "web" {
  for_each          = toset(["80", "443"]) # el 80 redirige a HTTPS y permite validar el certificado
  security_group_id = huaweicloud_networking_secgroup.web.id
  direction         = "ingress"
  ethertype         = "IPv4"
  protocol          = "tcp"
  port_range_min    = tonumber(each.key)
  port_range_max    = tonumber(each.key)
  remote_ip_prefix  = "0.0.0.0/0"
}

resource "huaweicloud_networking_secgroup_rule" "ssh" {
  for_each          = toset(var.origenes_ssh)
  security_group_id = huaweicloud_networking_secgroup.web.id
  direction         = "ingress"
  ethertype         = "IPv4"
  protocol          = "tcp"
  port_range_min    = 22
  port_range_max    = 22
  remote_ip_prefix  = each.key
}

resource "huaweicloud_networking_secgroup_rule" "postgres" {
  security_group_id = huaweicloud_networking_secgroup.base.id
  direction         = "ingress"
  ethertype         = "IPv4"
  protocol          = "tcp"
  port_range_min    = 5432
  port_range_max    = 5432
  remote_group_id   = huaweicloud_networking_secgroup.web.id
}

# ── Servidor web ─────────────────────────────────────────────────────

data "huaweicloud_compute_flavors" "web" {
  availability_zone = local.zona
  performance_type  = "normal"
  cpu_core_count    = var.servidor.cpu
  memory_size       = var.servidor.memoria_gb
}

data "huaweicloud_images_image" "ubuntu" {
  name_regex   = "^Ubuntu 24\\.04 server 64bit$" # sin las variantes con GPU, ARM o bare metal
  architecture = "x86"
  visibility   = "public"
  most_recent  = true
}

resource "huaweicloud_kps_keypair" "web" {
  name       = var.nombre
  public_key = var.clave_publica_ssh
}

resource "huaweicloud_compute_instance" "web" {
  name               = "${var.nombre}-web"
  image_id           = data.huaweicloud_images_image.ubuntu.id
  flavor_id          = data.huaweicloud_compute_flavors.web.ids[0]
  availability_zone  = local.zona
  key_pair           = huaweicloud_kps_keypair.web.name
  security_group_ids = [huaweicloud_networking_secgroup.web.id]
  system_disk_size   = var.servidor.disco_gb
  tags               = local.etiquetas

  # La IP se asigna al crear el servidor porque el primer arranque ya descarga paquetes. No se libera si se recrea.
  eip_id                    = huaweicloud_vpc_eip.web.id
  delete_eip_on_termination = false

  network {
    uuid = huaweicloud_vpc_subnet.red.id
  }

  user_data = <<-EOT
    #cloud-config
    package_update: true
    packages: [docker.io, docker-compose-v2]
    runcmd:
      - install -d -m 700 /opt/alpa
  EOT

  # Una imagen de Ubuntu más nueva no debe recrear el servidor.
  lifecycle {
    ignore_changes = [image_id]
  }
}

resource "huaweicloud_vpc_eip" "web" {
  publicip {
    type = "5_bgp"
  }
  bandwidth {
    name        = var.nombre
    share_type  = "PER"
    size        = 5
    charge_mode = "traffic"
  }
  tags = local.etiquetas
}

# ── PostgreSQL ───────────────────────────────────────────────────────
# Sin dirección pública. SSL ya viene activo; con PostgreSQL, ssl_enable hace fallar la creación.

data "huaweicloud_rds_flavors" "base" {
  db_type           = "PostgreSQL"
  db_version        = var.base.version
  instance_mode     = "single"
  vcpus             = var.base.cpu
  memory            = var.base.memoria_gb
  availability_zone = local.zona
}

resource "huaweicloud_rds_instance" "base" {
  name              = "${var.nombre}-base"
  flavor            = data.huaweicloud_rds_flavors.base.flavors[0].name
  vpc_id            = huaweicloud_vpc.red.id
  subnet_id         = huaweicloud_vpc_subnet.red.id
  security_group_id = huaweicloud_networking_secgroup.base.id
  availability_zone = [local.zona]
  tags              = local.etiquetas

  db {
    type     = "PostgreSQL"
    version  = var.base.version
    password = var.clave_base
  }
  volume {
    type = "CLOUDSSD"
    size = var.base.disco_gb
  }
  backup_strategy {
    start_time = "08:00-09:00" # UTC: 3 a. m. en Colombia
    keep_days  = 7
  }
}

# Los roles alpa_web y alpa_carga los crea load.migrate.
resource "huaweicloud_rds_pg_database" "alpa" {
  instance_id = huaweicloud_rds_instance.base.id
  name        = "alpa"
}

# ── Imágenes y archivos ──────────────────────────────────────────────

resource "huaweicloud_swr_organization" "alpa" {
  name = var.organizacion_swr
}

resource "huaweicloud_swr_repository" "web" {
  organization = huaweicloud_swr_organization.alpa.name
  name         = "alpa-web"
  is_public    = false
}

# Imagen de entrenamiento: docs/alpa/modelarts.md
resource "huaweicloud_swr_repository" "modelo" {
  organization = huaweicloud_swr_organization.alpa.name
  name         = "alpa-modelo"
  is_public    = false
}

# Privado y sin cifrado del servidor: ModelArts no admite buckets cifrados. No guarda datos personales.
# force_destroy no serviría: el proveedor no borra las versiones anteriores. Cómo vaciarlo: docs/alpa/despliegue.md
resource "huaweicloud_obs_bucket" "modelos" {
  bucket     = var.bucket
  acl        = "private"
  versioning = true
  tags       = local.etiquetas
}
