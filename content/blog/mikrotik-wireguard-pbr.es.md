---
title: "Policy-based routing sobre WireGuard en MikroTik"
date: 2026-12-17
description: "Enrutar destinos concretos por un túnel WireGuard con address-lists y reglas mangle en RouterOS."
tags: ["mikrotik", "networking", "wireguard"]
---

Si solo necesitas que ciertos destinos pasen por WireGuard, no hace falta meter toda la red en el túnel. En RouterOS v7 bastan un `address-list`, un par de reglas mangle y una tabla de routing aparte. El resto del tráfico sigue saliendo por la WAN de siempre.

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

`allowed-address=0.0.0.0/0` solo le dice a WireGuard qué destinos se permiten dentro del túnel. No añade una ruta por defecto a la tabla `main`, así que el tráfico normal no se toca.

## 2. Crear una tabla de routing dedicada

Añade una tabla FIB aparte y apunta su ruta por defecto a `wg0`:

```
/routing table
add name=wg-route fib

/ip route
add dst-address=0.0.0.0/0 gateway=wg0 routing-table=wg-route
```

## 3. Casar destinos y marcar el tráfico

Mete en un `address-list` las IP o prefijos que quieras enrutar por el túnel, y en `prerouting`, marca las conexiones coincidentes y asigna su tabla de routing:

```
/ip firewall address-list
add list=via-wg address=203.0.113.10
add list=via-wg address=198.51.100.0/24

/ip firewall mangle
add chain=prerouting in-interface-list=LAN dst-address-list=via-wg connection-mark=no-mark action=mark-connection new-connection-mark=wg-conn passthrough=yes
add chain=prerouting in-interface-list=LAN connection-mark=wg-conn action=mark-routing new-routing-mark=wg-route passthrough=no
```

Filtrar por `in-interface-list=LAN` importa: los paquetes de vuelta que llegan por `wg0` se quedan en `main`, así alcanzan los hosts de la LAN en lugar de volver a entrar en el túnel.

### Cuidado con FastTrack

Si tienes la regla `fasttrack-connection` por defecto en `/ip firewall filter`, los paquetes fasttrackeados se saltan mangle. El primer paquete sale por `wg0` y el resto vuelve en silencio a la WAN habitual.

Se arregla limitando FastTrack a las conexiones sin marca:

```
/ip firewall filter
set [find action=fasttrack-connection] connection-mark=no-mark
```

El tráfico normal sigue fasttrackeado; solo las conexiones hacia el túnel pasan por mangle.

## 4. NAT y recorte de MSS

Haz masquerade del tráfico que sale por `wg0` para que el peer remoto vea la IP del túnel y no tus subredes privadas de la LAN:

```
/ip firewall nat
add chain=srcnat out-interface=wg0 action=masquerade
```

Como WireGuard añade overhead, el handshake TLS a veces se queda colgado si PMTUD se rompe por el camino. Recortar el MSS en los paquetes que salen del túnel lo evita:

```
/ip firewall mangle
add chain=forward out-interface=wg0 protocol=tcp tcp-flags=syn action=change-mss new-mss=clamp-to-pmtu passthrough=yes
```

## 5. Bloquear el tráfico si cae el túnel

Por defecto, si `wg0` cae y su ruta en `wg-route` queda inactiva, RouterOS vuelve a `main` y ese tráfico se escapa por la WAN habitual.

Si prefieres descartar ese tráfico antes que dejarlo salir por otra interfaz, añade una ruta blackhole con distancia mayor en la misma tabla:

```
/ip route
add dst-address=0.0.0.0/0 type=blackhole distance=2 routing-table=wg-route
```

Con `wg0` arriba gana la distancia `1`. Si cae, la distancia `2` recoge el tráfico y lo descarta.

## Cierre

Con esto, decidir qué pasa por WireGuard se reduce a mantener la lista `via-wg`. Añades una IP o una subred y sale por el túnel; la quitas y vuelve a la WAN de siempre.
