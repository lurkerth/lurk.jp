---
title: "Policy-based routing over WireGuard on MikroTik"
date: 2026-12-17
description: "Routing specific destinations through a WireGuard tunnel using address-lists and mangle rules on RouterOS."
tags: ["mikrotik", "networking", "wireguard"]
---

If you only need specific destinations to go through WireGuard, there is no reason to push your entire network into the tunnel. On RouterOS v7, an `address-list`, a pair of mangle rules, and a separate routing table handle it while everything else keeps leaving via your regular WAN.

## 1. Set up the WireGuard tunnel

Create the interface, add the remote peer, and assign the tunnel IP:

```
/interface wireguard
add name=wg0 listen-port=13231 mtu=1420

/interface wireguard peers
add interface=wg0 public-key="<peer-public-key>" endpoint-address=<peer-ip> endpoint-port=51820 allowed-address=0.0.0.0/0 persistent-keepalive=25

/ip address
add address=10.66.0.2/30 interface=wg0
```

Setting `allowed-address=0.0.0.0/0` only tells WireGuard which destinations are permitted inside the tunnel. It does not add a default route to the `main` routing table, so normal traffic stays untouched.

## 2. Create a dedicated routing table

Add a separate FIB table and point its default route at `wg0`:

```
/routing table
add name=wg-route fib

/ip route
add dst-address=0.0.0.0/0 gateway=wg0 routing-table=wg-route
```

## 3. Match destinations and mark the traffic

Put the IPs or prefixes you want routed over the tunnel into an `address-list`, then mark matching connections and their routing table in `prerouting`:

```
/ip firewall address-list
add list=via-wg address=203.0.113.10
add list=via-wg address=198.51.100.0/24

/ip firewall mangle
add chain=prerouting in-interface-list=LAN dst-address-list=via-wg connection-mark=no-mark action=mark-connection new-connection-mark=wg-conn passthrough=yes
add chain=prerouting in-interface-list=LAN connection-mark=wg-conn action=mark-routing new-routing-mark=wg-route passthrough=no
```

Matching `in-interface-list=LAN` matters: return packets coming back from `wg0` stay in `main` so they reach your LAN hosts instead of looping back into the tunnel.

### 3.1 Watch out for FastTrack

If you run the default `fasttrack-connection` rule in `/ip firewall filter`, fasttracked packets bypass mangle. The first packet leaves over `wg0`, and the rest silently fall back to your regular WAN.

Fix it by limiting FastTrack to unmarked connections:

```
/ip firewall filter
set [find action=fasttrack-connection] connection-mark=no-mark
```

Normal traffic stays fasttracked; only tunnel-bound connections go through mangle.

## 4. NAT and MSS clamping

Masquerade traffic leaving `wg0` so the remote peer sees the tunnel IP rather than your private LAN subnets:

```
/ip firewall nat
add chain=srcnat out-interface=wg0 action=masquerade
```

Because WireGuard adds overhead, TLS handshakes can occasionally stall if PMTUD breaks along the path. Clamping MSS on packets leaving the tunnel prevents that:

```
/ip firewall mangle
add chain=forward out-interface=wg0 protocol=tcp tcp-flags=syn action=change-mss new-mss=clamp-to-pmtu passthrough=yes
```

## 5. Fail closed if the tunnel drops

By default, if `wg0` goes down and its route in `wg-route` becomes inactive, RouterOS falls back to `main`, leaking that traffic out your regular WAN.

If you'd rather drop it than leak it, add a blackhole route with a higher distance in the same table:

```
/ip route
add dst-address=0.0.0.0/0 type=blackhole distance=2 routing-table=wg-route
```

When `wg0` is up, distance `1` wins. If it drops, distance `2` catches the traffic and discards it cleanly.

## Wrapping up

With this in place, controlling what goes over WireGuard comes down to maintaining the `via-wg` list. Add an IP or subnet and it leaves through the tunnel; remove it and it goes back to your regular WAN.
