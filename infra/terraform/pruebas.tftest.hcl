# terraform test: planea y aplica contra un proveedor simulado. No necesita cuenta ni crea recursos.
mock_provider "huaweicloud" {
  mock_data "huaweicloud_availability_zones" {
    defaults = { names = ["zona-1"] }
  }
  mock_data "huaweicloud_compute_flavors" {
    defaults = { ids = ["2c4g"] }
  }
  mock_data "huaweicloud_rds_flavors" {
    defaults = { flavors = [{ name = "rds.2c4g" }] }
  }
  mock_resource "huaweicloud_vpc_eip" {
    defaults = { address = "203.0.113.20" }
  }
  mock_resource "huaweicloud_rds_instance" {
    defaults = { private_ips = ["192.168.10.20"], private_dns_names = ["base.interna"] }
  }
}

variables {
  origenes_ssh      = ["203.0.113.10/32"]
  clave_publica_ssh = "ssh-rsa prueba"
  clave_base        = "Solo-para-pruebas-1"
  organizacion_swr  = "prueba"
  bucket            = "prueba"
}

run "la_base_solo_se_alcanza_desde_la_web" {
  assert {
    condition     = huaweicloud_networking_secgroup_rule.postgres.remote_group_id == huaweicloud_networking_secgroup.web.id
    error_message = "PostgreSQL debe aceptar solo al grupo de seguridad de la web."
  }
  assert {
    condition     = huaweicloud_rds_instance.base.security_group_id == huaweicloud_networking_secgroup.base.id
    error_message = "La base no está en su grupo de seguridad."
  }
  assert {
    condition     = output.base_de_datos.ip == "192.168.10.20"
    error_message = "La salida no trae la dirección privada de la base."
  }
}

# Lista cerrada: una regla nueva hace fallar la prueba hasta que alguien la revise y la agregue aquí.
run "no_hay_mas_entradas_que_las_previstas" {
  command = plan
  assert {
    condition = toset(flatten([
      for f in fileset(path.module, "*.tf") : regexall("resource \"(huaweicloud_[a-z_]*(?:secgroup_rule|eip)[a-z_]*\" \"[a-z0-9_]+)\"", file(f))
      ])) == toset([
      "huaweicloud_networking_secgroup_rule\" \"web",
      "huaweicloud_networking_secgroup_rule\" \"ssh",
      "huaweicloud_networking_secgroup_rule\" \"postgres",
      "huaweicloud_vpc_eip\" \"web",
    ])
    error_message = "Hay una regla de red o una IP pública que no está en la lista."
  }
  assert {
    condition     = toset([for r in huaweicloud_networking_secgroup_rule.web : r.port_range_max]) == toset([80, 443])
    error_message = "Internet solo debe entrar por los puertos 80 y 443."
  }
  assert {
    condition     = alltrue([for r in huaweicloud_networking_secgroup_rule.web : r.port_range_min == r.port_range_max])
    error_message = "Las reglas públicas deben abrir un solo puerto, no un rango."
  }
  assert {
    condition     = toset([for r in huaweicloud_networking_secgroup_rule.ssh : r.remote_ip_prefix]) == toset(var.origenes_ssh)
    error_message = "SSH debe aceptar solo a origenes_ssh."
  }
}

run "ssh_no_se_abre_a_internet" {
  command = plan
  variables {
    origenes_ssh = ["0.0.0.0/0"]
  }
  expect_failures = [var.origenes_ssh]
}
