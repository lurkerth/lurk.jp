---
title: "MikroTikで再帰ルーティングによるデュアルWANフェイルオーバー"
date: 2026-04-08
description: "RouterOSの再帰ルーティングで、2つのISP間のWANフェイルオーバーを自動化する。"
tags: ["mikrotik", "networking"]
---

自宅では光ファイバーを2本引いています。理由は単純で、片方のISPが止まると通信ごと落ちるのに飽きたからです。両方を MikroTik に繋いで、あとは機材に任せました。

使う手法は再帰ルーティングです。一度分かると、ほかのやり方には戻りにくくなります。

## よくあるやり方の問題

多くの人は、distance の違うデフォルトルートを2本置き、`check-gateway=ping` を付けます。動きます。ただし、ISP側のゲートウェイは ping に答え続けるのに、その先が全滅しているときは話が別です。PPPoE セッションは上がったまま、疎通はゼロ。ルーターは何事もないようにパケットを虚空へ送り続けます。

これでは困ります。

## 再帰ルーティング

考え方は単純です。ゲートウェイではなく、インターネット上のホストを ping します。

各 WAN に公開 IP を固定し、必ずその経路を通るようにします。

```
/ip route
add dst-address=8.8.8.8/32 gateway=wan1-interface scope=10 target-scope=10
add dst-address=8.8.4.4/32 gateway=wan2-interface scope=10 target-scope=10
```

`scope=10` と `target-scope=10` は connected ルートの scope と揃えてあるので、これらの経路は各 WAN インターフェイスから直接解決されます。下のデフォルトルートは `target-scope=11` なので、上で固定した経路を再帰的に辿れます。

その IP をデフォルトルートの gateway にします。

```
/ip route
add dst-address=0.0.0.0/0 gateway=8.8.8.8 distance=1 check-gateway=ping scope=30 target-scope=11
add dst-address=0.0.0.0/0 gateway=8.8.4.4 distance=2 check-gateway=ping scope=30 target-scope=11
```

`distance` は優先度で、小さい方が勝ちます。WAN1 が `distance=1`（主系）、WAN2 が `distance=2`（予備）です。RouterOS は `8.8.8.8` を WAN1 経由の固定ルートで再帰解決し、`check-gateway=ping` はその再帰先を ping します。ISP のゲートウェイではありません。それが要点です。

WAN1 の上流が落ちると `8.8.8.8` への ping が失敗し、ルートが外れ、通信は自動で WAN2 に移ります。WAN1 が戻ればルートも戻ります。操作は不要です。

## 監視先を1つにしない

Google DNS が落ちることは稀ですが、稀なことは起きます。念のため Quad9 でもう一組置いています。

```
/ip route
add dst-address=9.9.9.9/32 gateway=wan1-interface scope=10 target-scope=10
add dst-address=149.112.112.112/32 gateway=wan2-interface scope=10 target-scope=10
add dst-address=0.0.0.0/0 gateway=9.9.9.9 distance=1 check-gateway=ping scope=30 target-scope=11
add dst-address=0.0.0.0/0 gateway=149.112.112.112 distance=2 check-gateway=ping scope=30 target-scope=11
```

これで、WAN1 を死んだと判断するには `8.8.8.8` と `9.9.9.9` の両方が届かなくなっている必要があります。DNS が1台不調なだけでは、誤ってフェイルオーバーしません。

## おまけ: 送信元ベースのルーティング

特定の通信だけ、いつも同じ WAN から出したいことがあります。ルーティングテーブルとルールで足ります。

```
/routing table
add name=wan2 fib

/ip route
add dst-address=0.0.0.0/0 gateway=wan2-interface routing-table=wan2

/routing rule
add src-address=192.168.30.0/24 action=lookup-only-in-table table=wan2
```

そのサブネットからの通信は、状況に関係なく WAN2 から出ます。種類の違う通信を回線ごとに分けるときに使っています。

## まとめ

自分の環境では安定しています。数秒で切り替わり、自動で戻り、存在を忘れるくらいです。ネットワークはそうあるべきだと思っています。

スクリプトも cron も netwatch の小細工もありません。ルートだけです。

選んだ宛先だけトンネルへ流したい場合は、[WireGuard 上のポリシーベースルーティング](/blog/mikrotik-wireguard-pbr/) に書きました。
