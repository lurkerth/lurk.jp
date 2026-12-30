---
title: "Segmentación de VLAN con IRB y routing-instances en Junos"
date: 2026-12-25
description: "Aislar las tablas de routing de cada VLAN con gateways IRB e instancias virtual-router en Junos ELS."
tags: ["juniper", "junos", "networking"]
translated: true
---

Si el `irb` de cada VLAN se queda en `inet.0`, el switch enruta por defecto el tráfico entre esos segmentos y no separa unas VLAN de otras. Si metes cada `irb` en su propia routing-instance `virtual-router`, esa VLAN tiene una tabla aparte y queda aislada de las demás.

## 1. Definir las VLAN y las interfaces L3

Crea tres segmentos y asocia cada uno a una unidad IRB. En ELS, la interfaz de capa 3 de la VLAN es `irb`. Las versiones anteriores de Junos sin ELS usaban `vlan.<id>`:

```
set vlans prod vlan-id 10
set vlans prod l3-interface irb.10

set vlans dmz vlan-id 20
set vlans dmz l3-interface irb.20

set vlans mgmt vlan-id 99
set vlans mgmt l3-interface irb.99
```

La unidad IRB no tiene que coincidir con el VLAN ID. Si coinciden, `show vlans` y `show interfaces irb terse` se leen mejor.

## 2. Asignar puertos de acceso y trunk

Un puerto de acceso lleva una VLAN sin etiqueta. Un trunk lleva varias, etiquetadas:

```
set interfaces ge-0/0/1 unit 0 family ethernet-switching interface-mode access
set interfaces ge-0/0/1 unit 0 family ethernet-switching vlan members prod

set interfaces ge-0/0/2 unit 0 family ethernet-switching interface-mode access
set interfaces ge-0/0/2 unit 0 family ethernet-switching vlan members dmz

set interfaces ge-0/0/3 unit 0 family ethernet-switching interface-mode access
set interfaces ge-0/0/3 unit 0 family ethernet-switching vlan members mgmt

set interfaces ge-0/0/4 unit 0 family ethernet-switching interface-mode trunk
set interfaces ge-0/0/4 unit 0 family ethernet-switching vlan members [ prod dmz mgmt ]
```

Deja `ge-0/0/0` fuera de `ethernet-switching`. Es el uplink L3 etiquetado que se usa más adelante para configurar las routing-instances.

## 3. Configurar los gateways IRB

Pon en cada IRB la dirección de gateway que usarán los hosts de esa VLAN:

```
set interfaces irb unit 10 family inet address 10.10.10.1/24
set interfaces irb unit 20 family inet address 10.20.20.1/24
set interfaces irb unit 99 family inet address 10.99.99.1/24
```

Hasta que esos IRB pasen a routing-instances, todos están en `inet.0` y el switch enruta entre `prod`, `dmz` y `mgmt`.

## 4. Aislar tablas con instancias virtual-router

Una ruta por defecto solo se instala si su next-hop se resuelve en la misma tabla. Etiqueta el uplink, da a cada segmento una subinterfaz de tránsito y métela en la misma routing-instance que el IRB correspondiente:

```
set interfaces ge-0/0/0 vlan-tagging
set interfaces ge-0/0/0 unit 10 vlan-id 10
set interfaces ge-0/0/0 unit 10 family inet address 10.0.10.2/30
set interfaces ge-0/0/0 unit 20 vlan-id 20
set interfaces ge-0/0/0 unit 20 family inet address 10.0.20.2/30
set interfaces ge-0/0/0 unit 99 vlan-id 99
set interfaces ge-0/0/0 unit 99 family inet address 10.0.99.2/30

set routing-instances prod instance-type virtual-router
set routing-instances prod interface irb.10
set routing-instances prod interface ge-0/0/0.10
set routing-instances prod routing-options static route 0.0.0.0/0 next-hop 10.0.10.1

set routing-instances dmz instance-type virtual-router
set routing-instances dmz interface irb.20
set routing-instances dmz interface ge-0/0/0.20
set routing-instances dmz routing-options static route 0.0.0.0/0 next-hop 10.0.20.1

set routing-instances mgmt instance-type virtual-router
set routing-instances mgmt interface irb.99
set routing-instances mgmt interface ge-0/0/0.99
set routing-instances mgmt routing-options static route 0.0.0.0/0 next-hop 10.0.99.1
```

Ahora cada instancia tiene su propia tabla: `prod.inet.0`, `dmz.inet.0` y `mgmt.inet.0`. Un host de `prod` puede llegar a `10.10.10.1` y al next-hop por defecto `10.0.10.1`. No tiene ruta hacia `10.20.20.0/24` ni hacia `10.99.99.0/24`.

Los VLAN ID de `ge-0/0/0` son independientes de las VLAN del switch. Reutilizar 10, 20 y 99 facilita identificar las VLAN en el firewall o router al que se conecta el switch. En un SRX valen las mismas sentencias de IRB y routing-instance. Para que haya forwarding, esas interfaces tienen que estar en security zones.

### 4.1 Cuidado con inet.0 y los IRB inactivos

Si creas `irb.20` y omites `set routing-instances dmz interface irb.20`, ese IRB se queda en `inet.0`. El switch sigue enrutando entre todas las redes conectadas que queden en la tabla por defecto, así que `dmz` puede comunicarse con ellas y nadie te avisa.

Un `irb` también sigue en `up/down` hasta que al menos un puerto físico de esa VLAN esté up. Si los puertos de acceso están desconectados o el trunk no transporta esa VLAN, no se puede acceder al gateway aunque la configuración se haya aplicado.

## 5. Comprobar la separación

Confirma las VLAN, el estado de los IRB y que `prod` solo conoce sus prefijos:

```
show vlans
show interfaces irb terse
show route table prod.inet.0
ping routing-instance prod 10.0.10.1
```

`show route table prod.inet.0` debería listar `10.10.10.0/24`, `10.0.10.0/30` y `0.0.0.0/0` vía `10.0.10.1`. Los prefijos de `dmz` y `mgmt` no deberían aparecer. Repite la consulta para `dmz.inet.0` y `mgmt.inet.0`.

## Resumen

Para añadir otro segmento aislado basta con una VLAN, un `irb` y un `virtual-router` con su propia ruta por defecto. Si más adelante dos segmentos tienen que comunicarse de forma controlada, pasa ese tráfico por un firewall o una security zone de SRX, o pasa solo determinados prefijos de una tabla a otra con un RIB-group o una política de importación explícita, y deja el resto de tablas fuera de `inet.0`.

Feliz Navidad, y que las rutas se queden donde las pusiste.
