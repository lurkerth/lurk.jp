---
title: "Dual WAN failover with recursive routing on MikroTik"
date: 2026-04-08
description: "Automatic WAN failover between two ISPs using recursive routing on RouterOS."
tags: ["mikrotik", "networking"]
---

I run two fiber connections at home so one ISP outage does not take the network down. Recursive routing on RouterOS pings a host on the internet through each WAN, then withdraws that default route when the probe stops answering.

## 1. Pin a probe address to each WAN

Give each WAN a public IP that always leaves through that link:

```
/ip route
add dst-address=8.8.8.8/32 gateway=wan1-interface scope=10 target-scope=10
add dst-address=8.8.4.4/32 gateway=wan2-interface scope=10 target-scope=10
```

`scope=10` and `target-scope=10` match the scope of connected routes, so these prefixes resolve directly through each WAN interface.

## 2. Point the default routes at the probes

Use those addresses as the gateways of the default routes:

```
/ip route
add dst-address=0.0.0.0/0 gateway=8.8.8.8 distance=1 check-gateway=ping scope=30 target-scope=11
add dst-address=0.0.0.0/0 gateway=8.8.4.4 distance=2 check-gateway=ping scope=30 target-scope=11
```

Lower `distance` wins. WAN1 uses `distance=1` as the primary path and WAN2 uses `distance=2` as the fallback. The default routes use `target-scope=11`, so they resolve recursively through the pinned routes above. `check-gateway=ping` then probes that recursive target, not the ISP gateway.

If WAN1 loses upstream, the ping to `8.8.8.8` fails, RouterOS marks that default route inactive, and traffic moves to WAN2. When WAN1 returns, the route returns with it.

### 2.1 Watch out for check-gateway on the ISP gateway

Two default routes with different distances and `check-gateway=ping` keep working until the ISP gateway still answers while the path behind it is down. A PPPoE session can stay up with no connectivity, and the router keeps forwarding on that route.

## 3. Add a second probe per WAN

A single probe host can fail on its own. Add a second pair that uses Quad9:

```
/ip route
add dst-address=9.9.9.9/32 gateway=wan1-interface scope=10 target-scope=10
add dst-address=149.112.112.112/32 gateway=wan2-interface scope=10 target-scope=10
add dst-address=0.0.0.0/0 gateway=9.9.9.9 distance=1 check-gateway=ping scope=30 target-scope=11
add dst-address=0.0.0.0/0 gateway=149.112.112.112 distance=2 check-gateway=ping scope=30 target-scope=11
```

WAN1 stays primary while either `8.8.8.8` or `9.9.9.9` still answers. Both probes have to fail before those `distance=1` routes go inactive.

## 4. Send a subnet out a specific WAN

To keep one subnet on WAN2 regardless of failover, add a routing table and a source rule:

```
/routing table
add name=wan2 fib

/ip route
add dst-address=0.0.0.0/0 gateway=wan2-interface routing-table=wan2

/routing rule
add src-address=192.168.30.0/24 action=lookup-only-in-table table=wan2
```

Traffic from `192.168.30.0/24` then leaves through WAN2 only.

## 5. Verify failover

Print the default routes and confirm the WAN1 entries carry the `A` flag:

```
/ip route print where dst-address=0.0.0.0/0
```

Disable WAN1, then print the table again:

```
/interface disable wan1-interface
/ip route print where dst-address=0.0.0.0/0
```

The WAN1 default routes should show the `I` flag, and a WAN2 default route should stay active. Blocking both WAN1 probe addresses has the same effect, because `check-gateway=ping` needs those hosts to answer. With the second probe in place, both WAN1 probes must fail before failover. Re-enable the interface when you are done:

```
/interface enable wan1-interface
```

## Wrapping up

Failover and failback then run from the routing table alone. There are no scripts, cron jobs, or netwatch rules.

If you want to send only selected destinations through a tunnel, I wrote that up in [policy-based routing over WireGuard](/blog/mikrotik-wireguard-pbr/).
