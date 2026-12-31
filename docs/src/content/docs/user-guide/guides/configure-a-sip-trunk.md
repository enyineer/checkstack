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
| Provider address, provider port, connection type | The trunk's address. UDP on port 5060 is the default. TCP is supported; TLS is not. See [How Checkstack finds the server](#how-checkstack-finds-the-server). |
| Provider domain | SIP domain for the `From` header and request address. Defaults to the provider address. |
| Username, password | Digest credentials. Leave empty for IP-authenticated trunks. Store the password as a secret and reference it as `${{ secrets.NAME }}`. |
| Caller number, caller name | What the callee's phone shows. Many carriers only accept numbers they have verified for you. |
| Sign in to the provider before calling | Register with the trunk before calling. Needed only by trunks that refuse calls from unregistered clients. The registration lives while calls run. Incoming calls are not supported. |
| Renew sign-in every | How long a sign-in is asked to last. A provider that wants a longer time (`423 Interval Too Brief`) gets the time it names. |
| Strip plus | Dial `4915112345678` instead of `+4915112345678` for trunks that reject the plus sign. |
| Public address | The address the trunk must send audio to. Set it when Checkstack runs behind NAT or in a container. Empty means the local interface address. |
| Local SIP port | Fixed local port for SIP. `0` picks a free port. |
| RTP port range | The UDP ports used for audio. Default `20000-20099`. Each concurrent call uses one even port, so the default range allows 50 calls at once. |
| Ring timeout | Hang up (SIP `CANCEL`) when nobody answers within this many seconds. |
| Maximum call length | Safety limit for a single call, at most 12 minutes. |

You can type the caller number with spaces, slashes, brackets, dots or dashes, for example `+49 30 123/4567`. Checkstack removes them when it dials and keeps the number as you typed it. It does not add a country code, so enter the form your provider expects. A user name with letters is sent unchanged.

To keep a saved password or token, leave its field blank. When you change the address it is sent to, Checkstack asks for it again, unless you may use secrets.

Use **Test** on the provider to check the setup: with no phone number it sends a SIP `OPTIONS` probe (any answer, even `401`, proves the trunk is reachable); with a number it places a short test call, at most one every half minute.

## What the callee hears

Checkstack prepares everything a call can say and dials once it is ready, so the person who answers hears the alert at once. Fixed sentences are stored and prepared only once, until you change their text, the voice or a pronunciation. Only the part about the alert, such as its title, is prepared for each call, which takes a few seconds with a slow voice.

Texts the assistant writes are also finished before the call. Only its answers to what the person says are created during the call.

An alert never waits long for its voice: after 15 seconds Checkstack calls anyway. If the first sentence is still not ready when the call is answered, the callee first hears a short fixed line ("This is Checkstack with an alert."), then the alert.

## How Checkstack finds the server

Many providers publish their servers only as SRV records, and the plain address record of the same name can point to a server that never answers. Checkstack therefore looks up the server like this:

1. An IP address is used as it is.
2. With a provider port other than 5060, Checkstack uses the addresses of the name and that port.
3. With port 5060, Checkstack asks for the SRV records `_sip._udp.<address>` (or `_sip._tcp.<address>` for TCP) and tries their servers by priority and weight. Without SRV records it uses the addresses of the name.

When a server does not answer, or answers `503 Service Unavailable` before the phone rings, Checkstack tries the next one. All servers together get about 16 seconds to send a first answer, so **Test** and a real alert do not wait for minutes. Any other answer, also an error such as `403` or `404`, is final: Checkstack does not place the call a second time elsewhere. Link-local and cloud metadata addresses are refused; a PBX with a private address in your network works.

For example, with `sip.example.com` as provider address:

```text
_sip._udp.sip.example.com.  SRV 10 0 5060 sip1.example.com.
_sip._udp.sip.example.com.  SRV 20 0 5060 sip2.example.com.
```

Checkstack calls through `sip1.example.com` and uses `sip2.example.com` when the first one stays silent.

> [!NOTE]
> Some providers, often internet providers, only answer their own DNS servers. Checkstack then reports that there is no address for the name. Either forward that name in your DNS server to the provider's DNS servers, or enter the server's IP address as **Provider address** and the name as **Provider domain**.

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
| "The provider rejected the sign-in (401 Unauthorized)" or "(403 Forbidden)" | Wrong username or password. |
| "The provider asks for a sign-in ... but no username and password are set" | Enter them under **Account**. |
| "The provider does not know this account (404 Not Found)" | Wrong username or provider domain. |
| "The provider does not accept how often Checkstack signs in" | Set a longer time for **Renew sign-in every**. |
| "The provider at ... did not answer" | Wrong address, port or connection type, a firewall, or the trunk drops unknown sources. |
| "There is no address for ..." | The name is misspelled, or only the provider's DNS servers know it. See [How Checkstack finds the server](#how-checkstack-finds-the-server). |
| "... does not offer SIP over UDP" | Change the connection type. |
| `failed`: "answered without PCMU/PCMA audio" | The trunk only offers other codecs. Enable G.711 on it. |
| Callee hears nothing | RTP blocked or wrong public address. |
| Calls end as "no key pressed" although keys were pressed | The trunk sends DTMF in-band. Switch to RFC 4733 or SIP INFO. |
| `no_answer` after the ring timeout | Nobody picked up; Checkstack sent `CANCEL`. |
