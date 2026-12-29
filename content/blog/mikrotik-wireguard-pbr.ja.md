---
title: "MikroTikでWireGuard向けのポリシーベースルーティング"
date: 2026-12-17
description: "RouterOSで address-list と mangle ルールを使い、特定の宛先だけ WireGuard トンネルへ流す。"
tags: ["mikrotik", "networking", "wireguard"]
---

特定の宛先だけ WireGuard に通したいなら、ネットワーク全体をトンネルへ入れる必要はありません。RouterOS v7 では、`address-list`、mangle ルール2本、別のルーティングテーブルで足ります。それ以外の通信は、これまでどおり通常の WAN から出ます。

## 1. WireGuard トンネルを用意する

インターフェイスを作り、対向ピアを追加し、トンネルの IP を付けます。

```
/interface wireguard
add name=wg0 listen-port=13231 mtu=1420

/interface wireguard peers
add interface=wg0 public-key="<peer-public-key>" endpoint-address=<peer-ip> endpoint-port=51820 allowed-address=0.0.0.0/0 persistent-keepalive=25

/ip address
add address=10.66.0.2/30 interface=wg0
```

`allowed-address=0.0.0.0/0` は、トンネル内で許可する宛先を WireGuard に伝えているだけです。`main` のルーティングテーブルにデフォルトルートは入らないので、通常の通信はそのままです。

## 2. 専用のルーティングテーブルを作る

別の FIB テーブルを追加し、そのデフォルトルートを `wg0` に向けます。

```
/routing table
add name=wg-route fib

/ip route
add dst-address=0.0.0.0/0 gateway=wg0 routing-table=wg-route
```

## 3. 宛先を照合してマークする

トンネルへ流したい IP やプレフィックスを `address-list` に入れ、`prerouting` で該当コネクションとそのルーティングテーブルをマークします。

```
/ip firewall address-list
add list=via-wg address=203.0.113.10
add list=via-wg address=198.51.100.0/24

/ip firewall mangle
add chain=prerouting in-interface-list=LAN dst-address-list=via-wg connection-mark=no-mark action=mark-connection new-connection-mark=wg-conn passthrough=yes
add chain=prerouting in-interface-list=LAN connection-mark=wg-conn action=mark-routing new-routing-mark=wg-route passthrough=no
```

`in-interface-list=LAN` で絞るのが大事です。`wg0` から戻ってきたパケットは `main` に残り、トンネルへ折り返さず LAN のホストへ届きます。

### 3.1 FastTrack に注意

`/ip firewall filter` にデフォルトの `fasttrack-connection` ルールがあると、fasttrack されたパケットは mangle を飛ばします。最初のパケットは `wg0` から出ますが、残りは黙って通常の WAN に戻ります。

FastTrack をマークなしのコネクションに限れば直ります。

```
/ip firewall filter
set [find action=fasttrack-connection] connection-mark=no-mark
```

通常の通信は fasttrack のまま、トンネル向けのコネクションだけが mangle を通ります。

## 4. NAT と MSS クランプ

`wg0` から出る通信を masquerade し、対向ピアからはプライベートな LAN サブネットではなくトンネル IP が見えるようにします。

```
/ip firewall nat
add chain=srcnat out-interface=wg0 action=masquerade
```

WireGuard はオーバーヘッドがあるので、経路上で PMTUD が壊れると TLS ハンドシェイクが止まることがあります。トンネルから出るパケットの MSS をクランプすると防げます。

```
/ip firewall mangle
add chain=forward out-interface=wg0 protocol=tcp tcp-flags=syn action=change-mss new-mss=clamp-to-pmtu passthrough=yes
```

## 5. トンネルが落ちたら閉じる

デフォルトでは、`wg0` が落ちて `wg-route` のルートが inactive になると、RouterOS は `main` に戻り、その通信が通常の WAN へ漏れます。

漏らすより捨てたいなら、同じテーブルに distance の大きい blackhole ルートを足します。

```
/ip route
add dst-address=0.0.0.0/0 type=blackhole distance=2 routing-table=wg-route
```

`wg0` が上がっているときは distance `1` が勝ちます。落ちると distance `2` が受けて、通信をきれいに捨てます。

## まとめ

ここまで入れれば、WireGuard に何を通すかは `via-wg` リストの管理だけです。IP やサブネットを足せばトンネルから出て、消せば通常の WAN に戻ります。
