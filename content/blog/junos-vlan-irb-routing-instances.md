---
title: "VLAN segmentation with IRB and routing-instances on Junos"
date: 2026-12-25
description: "Isolating VLAN routing tables with IRB gateways and virtual-router instances on Junos ELS."
tags: ["juniper", "junos", "networking"]
---

If every VLAN's `irb` stays in `inet.0`, the switch routes between those segments by default and behaves like a flat inter-VLAN router. Putting each `irb` in its own `virtual-router` routing-instance gives that VLAN a separate table, so isolation is a property of the routing table.

## 1. Define the VLANs and L3 interfaces

Create three segments and bind each one to an IRB unit. ELS uses `irb` for the Layer 3 VLAN interface; legacy non-ELS Junos used `vlan.<id>`:

```
set vlans prod vlan-id 10
set vlans prod l3-interface irb.10

set vlans dmz vlan-id 20
set vlans dmz l3-interface irb.20

set vlans mgmt vlan-id 99
set vlans mgmt l3-interface irb.99
```

The IRB unit does not have to match the VLAN ID. Keeping them the same makes `show vlans` and `show interfaces irb terse` easier to read.

## 2. Assign access and trunk ports

Access ports carry one VLAN untagged. A trunk carries several, tagged:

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

Leave `ge-0/0/0` out of `ethernet-switching`. That port is the tagged L3 uplink used in the next routing-instance step.

## 3. Configure the IRB gateways

Give each IRB the gateway address hosts on that VLAN will use:

```
set interfaces irb unit 10 family inet address 10.10.10.1/24
set interfaces irb unit 20 family inet address 10.20.20.1/24
set interfaces irb unit 99 family inet address 10.99.99.1/24
```

Until those IRBs move into routing-instances, they all sit in `inet.0` and the switch will route between `prod`, `dmz`, and `mgmt`.

## 4. Isolate tables with virtual-router instances

A default route only installs if its next-hop resolves in the same table. Tag the uplink, give each segment a transit subinterface, and put that subinterface in the same routing-instance as the matching IRB:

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

Each instance now owns its table: `prod.inet.0`, `dmz.inet.0`, and `mgmt.inet.0`. A host in `prod` can reach `10.10.10.1` and the default next-hop `10.0.10.1`. It has no route to `10.20.20.0/24` or `10.99.99.0/24`.

The VLAN IDs on `ge-0/0/0` are independent of the switch VLANs. Reusing 10, 20, and 99 keeps the mapping obvious on the upstream firewall or router. On SRX the same IRB and routing-instance statements apply; forwarding still needs those interfaces in security zones.

### 4.1 Watch out for inet.0 and inactive IRBs

If you create `irb.20` and omit `set routing-instances dmz interface irb.20`, that IRB stays in `inet.0`. Connected routes for every interface still in the default table are reachable from each other, so `dmz` silently routes to whatever else remains in `inet.0`.

An `irb` also stays `up/down` until at least one physical member port in that VLAN is operationally `up`. Unplugged access ports, or a trunk that does not carry the VLAN, leave the gateway unreachable even though the address is committed.

## 5. Verify the separation

Confirm the VLANs, IRB state, and that `prod` only knows its own prefixes:

```
show vlans
show interfaces irb terse
show route table prod.inet.0
ping routing-instance prod 10.0.10.1
```

`show route table prod.inet.0` should list `10.10.10.0/24`, `10.0.10.0/30`, and `0.0.0.0/0` via `10.0.10.1`. The `dmz` and `mgmt` prefixes should be absent. Repeat the table lookup for `dmz.inet.0` and `mgmt.inet.0`.

## Wrapping up

Adding another isolated segment is a VLAN, an `irb`, and a `virtual-router` with its own default route. If two segments later need controlled traffic between them, send that through a firewall or SRX security zone, or leak selected prefixes with an explicit RIB-group or import policy, and keep the remaining tables out of `inet.0`.

Merry Christmas, and may your routes stay where you put them.
