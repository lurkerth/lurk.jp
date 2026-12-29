---
title: "Failover dual WAN con routing recursivo en MikroTik"
date: 2026-04-08
description: "Failover automático de WAN entre dos ISP usando routing recursivo en RouterOS."
tags: ["mikrotik", "networking"]
---

En casa tengo dos fibras. ¿Por qué? Porque me cansé de quedarme sin conexión cuando un ISP decide echarse la siesta. La solución era evidente: conectar las dos a un MikroTik y dejar que se apañen.

La técnica se llama routing recursivo y, cuando la ves, cuesta entender por qué alguien lo hace de otra forma.

## El problema del enfoque obvio

Casi todo el mundo pone dos rutas por defecto con distinta distancia y `check-gateway=ping`. Funciona... hasta que el gateway del ISP sigue respondiendo al ping mientras detrás está todo ardiendo. La sesión PPPoE sigue arriba y no hay conectividad. El router sigue tan contento reenviando paquetes al vacío.

No es lo ideal.

## Routing recursivo

La idea es muy simple: no hagas ping al gateway, haz ping a algo que esté de verdad en internet.

Fija una IP pública a cada WAN para que cada una tome siempre un camino concreto:

```
/ip route
add dst-address=8.8.8.8/32 gateway=wan1-interface scope=10 target-scope=10
add dst-address=8.8.4.4/32 gateway=wan2-interface scope=10 target-scope=10
```

`scope=10` y `target-scope=10` coinciden con el scope de las rutas connected, así que estas se resuelven directamente por cada interfaz WAN. Las rutas por defecto de abajo usan `target-scope=11`, y eso les permite resolverse de forma recursiva a través de las rutas fijadas arriba.

Luego usa esas IP como gateway de las rutas por defecto:

```
/ip route
add dst-address=0.0.0.0/0 gateway=8.8.8.8 distance=1 check-gateway=ping scope=30 target-scope=11
add dst-address=0.0.0.0/0 gateway=8.8.4.4 distance=2 check-gateway=ping scope=30 target-scope=11
```

`distance` es la prioridad de la ruta: gana la más baja. WAN1 lleva `distance=1` (principal) y WAN2 lleva `distance=2` (reserva). RouterOS resuelve `8.8.8.8` de forma recursiva por la ruta fijada vía WAN1, y `check-gateway=ping` hace ping a ese destino recursivo, no al gateway del ISP. De eso se trata.

Si WAN1 pierde el enlace hacia fuera, el ping a `8.8.8.8` falla, la ruta se retira y el tráfico pasa solo a WAN2. Cuando WAN1 vuelve, la ruta también. Sin intervenir y sin drama.

## No te fíes de un solo destino

Que se caiga el DNS de Google es raro, pero lo raro ocurre. Yo añado un segundo juego con Quad9 para quedarme tranquilo:

```
/ip route
add dst-address=9.9.9.9/32 gateway=wan1-interface scope=10 target-scope=10
add dst-address=149.112.112.112/32 gateway=wan2-interface scope=10 target-scope=10
add dst-address=0.0.0.0/0 gateway=9.9.9.9 distance=1 check-gateway=ping scope=30 target-scope=11
add dst-address=0.0.0.0/0 gateway=149.112.112.112 distance=2 check-gateway=ping scope=30 target-scope=11
```

Ahora hace falta que `8.8.8.8` y `9.9.9.9` dejen de responder para dar WAN1 por caída. Un DNS inestable no provoca un failover en falso.

## Extra: routing por origen

A veces quieres que cierto tráfico salga siempre por una WAN concreta. Esto se hace fácilmente con tablas y reglas de routing:

```
/routing table
add name=wan2 fib

/ip route
add dst-address=0.0.0.0/0 gateway=wan2-interface routing-table=wan2

/routing rule
add src-address=192.168.30.0/24 action=lookup-only-in-table table=wan2
```

Todo lo que sale de esa subred va por WAN2, pase lo que pase. Lo uso para separar tipos de tráfico entre enlaces.

## Cierre

A mí me ha ido muy sólido. El failover tarda segundos, la vuelta es automática y se me olvida que está ahí, que es exactamente como debería funcionar una red.

Sin scripts, sin cron, sin apaños con netwatch. Solo rutas.

Si solo quieres mandar destinos concretos por un túnel, lo dejé escrito en [policy-based routing sobre WireGuard](/blog/mikrotik-wireguard-pbr/).
