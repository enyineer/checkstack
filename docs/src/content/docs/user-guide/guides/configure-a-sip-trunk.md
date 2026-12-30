---
title: "Configure a SIP trunk for voice calls"
description: "Connect Checkstack to a SIP trunk or PBX so it can phone people directly, with NAT, port and keypad (DTMF) settings."
---

The **SIP trunk (direct)** phone provider lets Checkstack place phone calls itself, over a SIP trunk or a PBX such as Asterisk, FreeSWITCH or a carrier. The callee hears the call flow's prompts and can press keys ("press 1 to acknowledge"). This page covers what to set up on the trunk side and what to enter in Checkstack.

## Before you start

Checkstack speaks the prompts itself on a SIP trunk, and it ships no voice. Before you can activate the provider, install a text-to-speech engine or connect a speech server (the **Install a voice** step on the provider settings does it in one click). See [Choose speech providers](/checkstack/user-guide/guides/choose-speech-providers-for-voice-calls/).

You need a SIP trunk or PBX extension that:

- accepts outbound calls from Checkstack, authenticated by **IP address** or by **digest username and password**;
- offers **G.711** audio (PCMU and/or PCMA). Other codecs such as G.729 or Opus are not supported;
- sends keypad presses as **RFC 4733 telephone-event** (also called "RFC 2833" or "out-of-band DTMF"). SIP INFO key presses also work. In-band tones (audio beeps) are **not** recognized.

> [!IMPORTANT]
> If your trunk is set to in-band DTMF, keypad presses never reach Checkstack and calls end as "no key pressed". Switch the trunk or extension to RFC 4733 (`rfc4733` in Asterisk `dtmf_mode`, `rfc2833` in older setups).

## Settings

| Setting | Meaning |
|---------|---------|
| Host, port, transport | The trunk's address. UDP on port 5060 is the default. TCP is supported; TLS is not. |
| Domain | SIP domain for the `From` header and request address. Defaults to the host. |
| Username, password | Digest credentials. Leave empty for IP-authenticated trunks. Store the password as a secret and reference it as `${{ secrets.NAME }}`. |
| Caller number, display name | What the callee's phone shows. Many carriers only accept numbers they have verified for you. |
| Register | Register with the trunk before calling. Needed only by trunks that refuse calls from unregistered clients. The registration lives while calls run. Incoming calls are not supported. |
| Strip plus | Dial `4915112345678` instead of `+4915112345678` for trunks that reject the plus sign. |
| Public address | The address the trunk must send audio to. Set it when Checkstack runs behind NAT or in a container. Empty means the local interface address. |
| Local SIP port | Fixed local port for SIP. `0` picks a free port. |
| RTP port range | The UDP ports used for audio. Default `20000-20099`. Each concurrent call uses one even port, so the default range allows 50 calls at once. |
| Ring timeout | Hang up (SIP `CANCEL`) when nobody answers within this many seconds. |
| Maximum call length | Safety limit for a single call, at most 12 minutes. |

To keep a saved password or token, leave its field blank. When you change the address it is sent to, Checkstack asks for it again, unless you may use secrets.

Use **Test** on the provider to check the setup: with no phone number it sends a SIP `OPTIONS` probe (any answer, even `401`, proves the trunk is reachable); with a number it places a short test call, at most one every half minute.

## Firewall and NAT

SIP signaling and audio use different ports, and both must work in both directions:

```text
Checkstack  --- UDP/TCP 5060 (SIP) --->  trunk
Checkstack  <--- UDP 5060 replies ----   trunk
Checkstack  <=== UDP 20000-20099 (RTP, both ways) ===>  trunk
```

- Allow outbound UDP to the trunk and **inbound UDP on the RTP port range** from the trunk. Without the inbound rule you get one-way audio (the callee hears nothing, or Checkstack never sees key presses).
- Behind NAT, set **Public address** to the externally visible address and forward the RTP range to the Checkstack host. Checkstack answers the port the audio actually arrives from (symmetric RTP), which fixes most NAT setups where the trunk is also behind NAT. It only accepts audio and key presses from the trunk's own address and from the address the trunk names for the call, so a trunk with a separate media server has to name that server's public address.
- In a container, publish the RTP range one-to-one (`-p 20000-20099:20000-20099/udp`) so the port in the SDP matches the host port.
- Run Checkstack with a host network or fixed port mapping on every pod that can place calls. Calls are placed by whichever pod handles the job; each pod needs the same firewall rules.

## Example: Asterisk

```ini
; pjsip.conf - an endpoint for Checkstack with digest authentication
[checkstack]
type=endpoint
context=from-checkstack
disallow=all
allow=ulaw,alaw
dtmf_mode=rfc4733
direct_media=no
rtp_symmetric=yes
force_rport=yes
auth=checkstack
aors=checkstack

[checkstack]
type=auth
auth_type=userpass
username=checkstack
password=choose-a-long-secret

[checkstack]
type=aor
max_contacts=1
```

Then enter host, port, username `checkstack` and the password in Checkstack. Set the caller number to the extension or number your dialplan expects.

## Troubleshooting

| Symptom | Likely cause |
|---------|--------------|
| `failed`: "Authentication rejected by the trunk" | Wrong username or password, or the realm needs another account. |
| `failed`: "No response from the SIP trunk (timeout)" | Wrong host or port, firewall, or the trunk drops unknown sources. |
| `failed`: "answered without PCMU/PCMA audio" | The trunk only offers other codecs. Enable G.711 on it. |
| Callee hears nothing | RTP blocked or wrong public address. |
| Calls end as "no key pressed" although keys were pressed | The trunk sends DTMF in-band. Switch to RFC 4733 or SIP INFO. |
| `no_answer` after the ring timeout | Nobody picked up; Checkstack sent `CANCEL`. |
