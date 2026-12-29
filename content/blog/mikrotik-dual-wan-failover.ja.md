---
title: "MikroTikで再帰ルーティングによるデュアルWANフェイルオーバー"
date: 2026-04-08
description: "RouterOSの再帰ルーティングで、2つのISP間のWANフェイルオーバーを自動化する。"
tags: ["mikrotik", "networking"]
---

自宅では光ファイバーを2本引いています。片方の ISP が止まっても、ネットワーク全体が落ちないようにするためです。RouterOS の再帰ルーティングは、ISP のゲートウェイではなく各 WAN の先にあるホストを ping し、応答が止まったらそのデフォルトルートを外します。

## 1. 各 WAN に監視先アドレスを固定する

各 WAN から、必ずその回線を通る公開 IP を置きます。

```
/ip route
add dst-address=8.8.8.8/32 gateway=wan1-interface scope=10 target-scope=10
add dst-address=8.8.4.4/32 gateway=wan2-interface scope=10 target-scope=10
```

`scope=10` と `target-scope=10` は connected ルートの scope と揃えてあるので、これらの経路は各 WAN インターフェイスから直接解決されます。

## 2. デフォルトルートを監視先に向ける

そのアドレスをデフォルトルートの gateway にします。

```
/ip route
add dst-address=0.0.0.0/0 gateway=8.8.8.8 distance=1 check-gateway=ping scope=30 target-scope=11
add dst-address=0.0.0.0/0 gateway=8.8.4.4 distance=2 check-gateway=ping scope=30 target-scope=11
```

`distance` は小さい方が勝ちます。WAN1 が `distance=1` の主系、WAN2 が `distance=2` の予備です。デフォルトルートは `target-scope=11` なので、上で固定した経路を再帰的に辿れます。`check-gateway=ping` はその再帰先を ping します。ISP のゲートウェイではありません。

WAN1 の上流が落ちると `8.8.8.8` への ping が失敗し、そのデフォルトルートが inactive になり、通信は WAN2 に移ります。WAN1 が戻ればルートも戻ります。

### 2.1 ISP ゲートウェイへの check-gateway に注意

distance の違うデフォルトルートを2本置き、`check-gateway=ping` を付ける方法は、ISP 側のゲートウェイが ping に答えているあいだは動きます。その先が落ちていても PPPoE セッションが上がったままなら、ルーターはその経路へ送り続けます。

## 3. WAN ごとに監視先を1つ足す

監視先が1つだと、そのホスト自体の障害でも切り替わります。Quad9 でもう一組置きます。

```
/ip route
add dst-address=9.9.9.9/32 gateway=wan1-interface scope=10 target-scope=10
add dst-address=149.112.112.112/32 gateway=wan2-interface scope=10 target-scope=10
add dst-address=0.0.0.0/0 gateway=9.9.9.9 distance=1 check-gateway=ping scope=30 target-scope=11
add dst-address=0.0.0.0/0 gateway=149.112.112.112 distance=2 check-gateway=ping scope=30 target-scope=11
```

`8.8.8.8` か `9.9.9.9` のどちらかが応答しているあいだ、WAN1 は主系のままです。`distance=1` のルートが外れるには、両方の監視先が届かなくなっている必要があります。

## 4. サブネットを指定した WAN から出す

フェイルオーバーの状態に関係なく、あるサブネットを WAN2 に固定したいときは、ルーティングテーブルと送信元ルールを足します。

```
/routing table
add name=wan2 fib

/ip route
add dst-address=0.0.0.0/0 gateway=wan2-interface routing-table=wan2

/routing rule
add src-address=192.168.30.0/24 action=lookup-only-in-table table=wan2
```

`192.168.30.0/24` からの通信は、WAN2 だけから出ます。

## 5. フェイルオーバーを確認する

デフォルトルートを表示し、WAN1 側に `A` フラグが付いていることを確認します。

```
/ip route print where dst-address=0.0.0.0/0
```

WAN1 を無効にしてから、もう一度表示します。

```
/interface disable wan1-interface
/ip route print where dst-address=0.0.0.0/0
```

WAN1 のデフォルトルートには `I` フラグが付き、WAN2 のデフォルトルートは active のまま残るはずです。WAN1 の監視先を両方遮断しても同じ結果になります。`check-gateway=ping` は、それらのホストが応答することを見ているからです。監視先を2つ置いたあとでは、WAN1 の両方の監視先が失敗しないと切り替わりません。終わったらインターフェイスを戻します。

```
/interface enable wan1-interface
```

## まとめ

切り替えも戻りも、ルーティングテーブルだけで動きます。スクリプトも cron も netwatch も使いません。

選んだ宛先だけトンネルへ流したい場合は、[WireGuard 上のポリシーベースルーティング](/blog/mikrotik-wireguard-pbr/) に書きました。
