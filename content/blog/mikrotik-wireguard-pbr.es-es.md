---
title: "Policy-based routing con WireGuard en MikroTik"
date: 2026-12-17
description: "Enviar solo ciertos destinos por un túnel WireGuard con address-list y reglas mangle en RouterOS."
tags: ["mikrotik", "networking", "wireguard"]
translated: true
---

Si solo necesitas que ciertos destinos salgan por WireGuard, no hace falta meter toda la red en el túnel. En RouterOS v7 bastan un `address-list`, un par de reglas mangle y una tabla de routing aparte. El resto del tráfico sigue saliendo por la WAN de siempre.

## 1. Montar el túnel WireGuard

Crea la interfaz, añade el peer remoto y asigna la IP del túnel:

```
/interface wireguard
add name=wg0 listen-port=13231 mtu=1420

/interface wireguard peers
add interface=wg0 public-key="<peer-public-key>" endpoint-address=<peer-ip> endpoint-port=51820 allowed-address=0.0.0.0/0 persistent-keepalive=25

/ip address
add address=10.66.0.2/30 interface=wg0
```

`allowed-address=0.0.0.0/0` solo indica a WireGuard qué destinos pueden ir dentro del túnel. No añade una ruta por defecto a la tabla `main`, así que el tráfico normal no se toca.

## 2. Crear una tabla de routing propia

Añade una tabla FIB aparte y apunta su ruta por defecto a `wg0`:

```
/routing table
add name=wg-route fib

/ip route
add dst-address=0.0.0.0/0 gateway=wg0 routing-table=wg-route
```

## 3. Marcar el tráfico por destino

Mete en un `address-list` las IP o prefijos que quieras sacar por el túnel. Luego, en `prerouting`, marca las conexiones coincidentes y su tabla de routing:

```
/ip firewall address-list
add list=via-wg address=203.0.113.10
add list=via-wg address=198.51.100.0/24

/ip firewall mangle
add chain=prerouting in-interface-list=LAN dst-address-list=via-wg connection-mark=no-mark action=mark-connection new-connection-mark=wg-conn passthrough=yes
add chain=prerouting in-interface-list=LAN connection-mark=wg-conn action=mark-routing new-routing-mark=wg-route passthrough=no
```

Es importante limitar la regla a `in-interface-list=LAN`: los paquetes de vuelta que llegan por `wg0` se quedan en `main` y alcanzan los hosts de la LAN, en vez de volver a entrar en el túnel.

### 3.1 Cuidado con FastTrack

Si tienes la regla `fasttrack-connection` por defecto en `/ip firewall filter`, los paquetes que pasan por FastTrack se saltan mangle. El primer paquete sale por `wg0` y el resto vuelve a la WAN habitual sin que te enteres.

Se arregla limitando FastTrack a las conexiones sin marca:

```
/ip firewall filter
set [find action=fasttrack-connection] connection-mark=no-mark
```

El tráfico normal sigue pasando por FastTrack. Solo las conexiones hacia el túnel pasan por mangle.

## 4. NAT y MSS clamping

Aplica masquerade al tráfico que sale por `wg0`, para que el peer remoto vea la IP del túnel y no las subredes privadas de tu LAN:

```
/ip firewall nat
add chain=srcnat out-interface=wg0 action=masquerade
```

Como WireGuard añade bytes a cada paquete, el handshake TLS a veces se queda colgado si PMTUD falla en el camino. Hacer MSS clamping en los paquetes que salen del túnel lo evita:

```
/ip firewall mangle
add chain=forward out-interface=wg0 protocol=tcp tcp-flags=syn action=change-mss new-mss=clamp-to-pmtu passthrough=yes
```

## 5. Bloquear el tráfico si cae el túnel

Por defecto, si `wg0` cae y su ruta en `wg-route` queda inactiva, RouterOS vuelve a `main` y ese tráfico se escapa por la WAN habitual.

Si prefieres descartarlo a que salga por otra interfaz, añade en la misma tabla una ruta blackhole con una distancia mayor:

```
/ip route
add dst-address=0.0.0.0/0 type=blackhole distance=2 routing-table=wg-route
```

Con `wg0` arriba, gana la distancia `1`. Si cae, la distancia `2` recoge el tráfico y lo descarta.

## Resumen

Con esto, decidir qué sale por WireGuard se reduce a mantener la lista `via-wg`. Añades una IP o una subred y sale por el túnel. La quitas y vuelve a la WAN habitual.
