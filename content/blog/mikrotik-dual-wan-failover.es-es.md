---
title: "Failover dual WAN con routing recursivo en MikroTik"
date: 2026-04-08
description: "Failover automático entre dos ISP con routing recursivo en RouterOS."
tags: ["mikrotik", "networking"]
translated: true
---

En casa tengo dos conexiones de fibra para que una caída de un ISP no me deje sin red. Con routing recursivo, RouterOS hace ping a un host de internet a través de cada WAN y retira esa ruta por defecto cuando el host deja de responder.

## 1. Fijar un host de prueba para cada WAN

Asigna a cada WAN una IP pública que salga siempre por ese enlace:

```
/ip route
add dst-address=8.8.8.8/32 gateway=wan1-interface scope=10 target-scope=10
add dst-address=8.8.4.4/32 gateway=wan2-interface scope=10 target-scope=10
```

`scope=10` y `target-scope=10` coinciden con el scope de las rutas conectadas, así que estos prefijos se resuelven directamente a través de la interfaz de cada WAN.

## 2. Apuntar las rutas por defecto a esos hosts

Usa esas direcciones como gateway de las rutas por defecto:

```
/ip route
add dst-address=0.0.0.0/0 gateway=8.8.8.8 distance=1 check-gateway=ping scope=30 target-scope=11
add dst-address=0.0.0.0/0 gateway=8.8.4.4 distance=2 check-gateway=ping scope=30 target-scope=11
```

Tiene prioridad la ruta con menor `distance`. WAN1 usa `distance=1` como ruta principal y WAN2 usa `distance=2` como respaldo. Las rutas por defecto usan `target-scope=11`, así que se resuelven de forma recursiva a través de las rutas fijadas arriba. `check-gateway=ping` comprueba ese destino recursivo, no el gateway del ISP.

Si WAN1 pierde la salida, el ping a `8.8.8.8` falla, RouterOS marca esa ruta por defecto como inactiva y el tráfico pasa a WAN2. Cuando WAN1 vuelve, su ruta se reactiva.

### 2.1 Cuidado con vigilar solo el gateway del ISP

Poner dos rutas por defecto con distinta distancia y `check-gateway=ping` falla si el gateway del ISP sigue respondiendo pero no hay conexión más allá. Una sesión PPPoE puede seguir activa sin conectividad, y el router seguirá enviando el tráfico por esa ruta.

## 3. Añadir otro host por WAN

Ese host también puede fallar por su cuenta. Añade un segundo par con Quad9:

```
/ip route
add dst-address=9.9.9.9/32 gateway=wan1-interface scope=10 target-scope=10
add dst-address=149.112.112.112/32 gateway=wan2-interface scope=10 target-scope=10
add dst-address=0.0.0.0/0 gateway=9.9.9.9 distance=1 check-gateway=ping scope=30 target-scope=11
add dst-address=0.0.0.0/0 gateway=149.112.112.112 distance=2 check-gateway=ping scope=30 target-scope=11
```

WAN1 sigue siendo la principal mientras responda `8.8.8.8` o `9.9.9.9`. Tienen que fallar los dos para que las rutas con `distance=1` pasen a inactivas.

## 4. Sacar una subred por una WAN concreta

Para que una subred salga siempre por WAN2, independientemente del failover, añade una tabla de routing y una regla por origen:

```
/routing table
add name=wan2 fib

/ip route
add dst-address=0.0.0.0/0 gateway=wan2-interface routing-table=wan2

/routing rule
add src-address=192.168.30.0/24 action=lookup-only-in-table table=wan2
```

A partir de ahí, el tráfico de `192.168.30.0/24` solo saldrá por WAN2.

## 5. Comprobar el failover

Muestra las rutas por defecto y comprueba que las de WAN1 tienen el flag `A`:

```
/ip route print where dst-address=0.0.0.0/0
```

Desactiva WAN1 y vuelve a mostrar la tabla:

```
/interface disable wan1-interface
/ip route print where dst-address=0.0.0.0/0
```

Las rutas por defecto de WAN1 deberían aparecer con el flag `I`, y debería quedar activa una ruta por defecto de WAN2. Bloquear los dos hosts de WAN1 tiene el mismo efecto, porque `check-gateway=ping` necesita que esos hosts respondan. Con el segundo host, tienen que fallar los dos de WAN1 para que se produzca el failover. Cuando termines, vuelve a activar la interfaz:

```
/interface enable wan1-interface
```

## Resumen

El failover y la vuelta a la ruta principal dependen solo de la tabla de routing. No hacen falta scripts, tareas cron ni reglas netwatch.

Si quieres enviar por un túnel solo el tráfico hacia ciertos destinos, lo explico en [policy-based routing con WireGuard](/blog/mikrotik-wireguard-pbr/).
