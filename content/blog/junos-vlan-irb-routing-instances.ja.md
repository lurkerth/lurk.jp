---
title: "JunosでIRBとrouting-instancesによるVLAN分離"
date: 2026-12-25
description: "Junos ELSで、IRBゲートウェイと virtual-router インスタンスを使い VLAN ごとのルーティングテーブルを分離する。"
tags: ["juniper", "junos", "networking"]
---

すべての VLAN の `irb` が `inet.0` に残っていると、スイッチはデフォルトでそれらのセグメント間をルーティングし、フラットな VLAN 間ルーターのように振る舞います。各 `irb` を専用の `virtual-router` routing-instance に入れると、その VLAN は別テーブルを持ち、分離はルーティングテーブルの性質になります。

## 1. VLAN と L3 インターフェイスを定義する

セグメントを3つ作り、それぞれを IRB ユニットに結びます。ELS では Layer 3 の VLAN インターフェイスに `irb` を使います。従来の非 ELS Junos では `vlan.<id>` でした。

```
set vlans prod vlan-id 10
set vlans prod l3-interface irb.10

set vlans dmz vlan-id 20
set vlans dmz l3-interface irb.20

set vlans mgmt vlan-id 99
set vlans mgmt l3-interface irb.99
```

IRB ユニットは VLAN ID と一致している必要はありません。揃えておくと `show vlans` と `show interfaces irb terse` が読みやすくなります。

## 2. アクセスポートとトランクポートを割り当てる

アクセスポートは1つの VLAN をタグなしで運びます。トランクは複数をタグ付きで運びます。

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

`ge-0/0/0` は `ethernet-switching` から外しておきます。このポートは、次の routing-instance の手順で使うタグ付き L3 アップリンクです。

## 3. IRB ゲートウェイを設定する

各 IRB に、その VLAN のホストが使うゲートウェイアドレスを付けます。

```
set interfaces irb unit 10 family inet address 10.10.10.1/24
set interfaces irb unit 20 family inet address 10.20.20.1/24
set interfaces irb unit 99 family inet address 10.99.99.1/24
```

これらの IRB を routing-instance へ移すまでは、すべて `inet.0` にあり、スイッチは `prod`、`dmz`、`mgmt` の間をルーティングします。

## 4. virtual-router インスタンスでテーブルを分離する

デフォルトルートは、ネクストホップが同じテーブルで解決できるときだけ入ります。アップリンクにタグを付け、セグメントごとにトランジット用サブインターフェイスを用意し、対応する IRB と同じ routing-instance に入れます。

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

各インスタンスは自分のテーブルを持ちます。`prod.inet.0`、`dmz.inet.0`、`mgmt.inet.0` です。`prod` のホストは `10.10.10.1` とデフォルトネクストホップ `10.0.10.1` に届きます。`10.20.20.0/24` や `10.99.99.0/24` への経路はありません。

`ge-0/0/0` 上の VLAN ID は、スイッチ側の VLAN とは独立です。10、20、99 を再利用すると、上流のファイアウォールやルーターで対応が分かりやすくなります。SRX でも同じ IRB と routing-instance の文が使えます。転送するには、それらのインターフェイスを security zone に入れる必要があります。

### 4.1 inet.0 と inactive な IRB に注意

`irb.20` を作って `set routing-instances dmz interface irb.20` を忘れると、その IRB は `inet.0` に残ります。デフォルトテーブルに残っているインターフェイスの connected ルートは互いに到達できるので、`dmz` は `inet.0` に残ったほかの宛先へ黙ってルーティングします。

また、その VLAN の物理メンバーポートが少なくとも1つ operationally `up` になるまで、`irb` は `up/down` のままです。アクセスポートが抜けている、あるいはトランクがその VLAN を運んでいないと、アドレスは commit 済みでもゲートウェイには届きません。

## 5. 分離を確認する

VLAN、IRB の状態、そして `prod` が自分のプレフィックスだけを知っていることを確認します。

```
show vlans
show interfaces irb terse
show route table prod.inet.0
ping routing-instance prod 10.0.10.1
```

`show route table prod.inet.0` には `10.10.10.0/24`、`10.0.10.0/30`、および `10.0.10.1` 経由の `0.0.0.0/0` が出るはずです。`dmz` と `mgmt` のプレフィックスは出ません。`dmz.inet.0` と `mgmt.inet.0` でも同じ確認をします。

## まとめ

分離したセグメントを足す作業は、VLAN、`irb`、自分のデフォルトルートを持つ `virtual-router` です。あとから2つのセグメント間で制御された通信が必要になったら、ファイアウォールや SRX の security zone を通すか、明示的な RIB-group や import ポリシーで選んだプレフィックスだけをリークし、残りのテーブルは `inet.0` の外に置いたままにします。

メリークリスマス。経路が、置いた場所にありますように。
