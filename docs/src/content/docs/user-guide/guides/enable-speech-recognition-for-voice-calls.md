---
title: "Enable speech recognition for voice calls"
description: "Download the speech model once so voice calls understand spoken answers, and check what the assistant in calls needs."
---

Voice calls can listen to a spoken answer ("yes, I'm on it") as well as key presses. Checkstack recognizes speech **on your own server** with whisper.cpp, a small program that runs next to Checkstack. The program ships in the Checkstack image. This page is the whisper.cpp card of the [speech provider library](/checkstack/user-guide/guides/choose-speech-providers-for-voice-calls/), where you can also choose other engines. The speech **model** (150 or 490 MB, your choice) does not, so you install it once from the whisper.cpp card. Nothing is sent to a cloud speech service.

Until you enable it, nothing breaks: **Listen** nodes in your call flows fall back to key presses, exactly like **Ask for a key**.

## Before you start

- You need the global rule to manage voice providers (administrators have it).
- The server needs 150 MB (base model) or 500 MB (small model) of free space in its **data volume** (`CHECKSTACK_DATA_DIR`, `/app/data` in the container image). The model is stored in `voice/engines/whisper-cpp/` below it. Keep that directory on a volume so a restart or an upgrade does not download the model again.
- The server must reach `huggingface.co` once to download the model.
- Speech recognition uses CPU while a caller speaks. At most two transcriptions run at the same time per instance and the others wait briefly, then the answer counts as not heard.

## Choose a model

| Model | Size | Needs | Trade-off |
|---|---|---|---|
| **Whisper base, English only** | 148 MB | 1 or 2 CPU cores | About 3 times faster, a little less accurate on unusual words. Answers in 1 to 3 seconds on 2 cores. |
| **Whisper small, English only** | 488 MB | about 4 free CPU cores | More accurate. About 3 to 5 seconds on 4 cores, 5 to 7 seconds on 2 (measured on a fast Apple chip; a typical cloud core is slower). |

The page marks the model that fits the CPU of your server with **Recommended for this server**. A caller waits for the answer to be understood, so on a small server choose the base model.

> [!NOTE]
> Several pods: the choice is shared by all of them. Every pod keeps its own copy of the model on its own data volume and downloads it by itself when it lacks it (also a pod that joins later), so a call on any pod can transcribe once that pod has its copy. If all pods mount the same data volume, one download is enough. The settings page shows how many instances are ready ("Ready on 2 of 3 instances") and what the others are doing. The page also reads the CPU limit of the container, not the cores of the machine, to recommend a model. The limit is read from the cgroup the server process runs in and its parents (the tightest quota wins), so a limit set on a Kubernetes pod or a parent cgroup is honored too. A pod that shuts down cleanly removes its own entry from the list; one that disappears without warning is dropped after 90 seconds.

## Enable it

1. Open **Settings > Organization > Voice calls** and find the **whisper.cpp** card.
2. Pick a model under **Speech model**.
3. Click **Install**. The card lists every server with its state: **Not installed**, **Installing** with a percentage, **Ready** or **Failed** with the reason. You can leave the page. To change the model later, pick the other one and click **Switch model**; the old file is deleted.

To turn speech recognition off, click **Uninstall**. Calls stop understanding spoken answers and use key presses; every server deletes its copy.

Installing the model is the same mechanism as every other engine of the library: one shared setting, a checksum-verified download per server (or one download shared through your storage for large files), and no internet access needed when you [upload the files](/checkstack/user-guide/guides/choose-speech-providers-for-voice-calls/) yourself.

> [!NOTE]
> Upgrading from an earlier release: the model you had selected is imported into the library automatically at the first start, and a model file already on a server's disk is kept (it is checked against its SHA-256 and not downloaded again).

Checkstack downloads the model from its official source, the `ggerganov/whisper.cpp` repository on Hugging Face, pinned to one exact version, and compares its SHA-256 checksum with the pinned value before it is used. A file that does not match is deleted and the status says **Failed** with a checksum message; it is never used.

If the card says **The engine program is missing on this server**, the whisper.cpp program is missing from this installation (a custom image, or a development machine). In the official image it is already there. Build whisper.cpp yourself and set `WHISPER_CLI_PATH` to the `whisper-cli` binary.

## Check that it works

1. Build a flow with a **Listen** node (see [Call flows and the call builder](/checkstack/user-guide/concepts/call-flows/)).
2. Click **Test call**; the call goes to your own saved number.
3. When the prompt ends, say one of the phrases of a spoken answer.

The test call's timeline shows what was heard (`heard "yes, I will take it"`) and the outcome.

## The assistant in calls

Two features of voice calls use an AI model: **assistant-written speech** and a **Listen** node in assistant mode. Both use **one AI connection that you choose** under **Settings > Organization > Voice calls > Assistant**. Calls never pick a connection on their own; with none chosen, assistant-written nodes speak their fallback text and Listen nodes match only their phrases.

Calls are metered like the AI chat. The **spend cap** of the chosen connection (**Settings > Integrations**) counts the tokens that calls use for the person being called, together with their chat use, and a person over the cap hears the fixed text instead. The per-user tool budget applies too. An answer must come in time: each node has its own time budgets (see [Call flows and the call builder](/checkstack/user-guide/concepts/call-flows/)), and past them the fallback text is spoken or the node asks again. The assistant never has more access than the person being called, and it can only read.

## Troubleshooting

| Symptom | What to check |
|---|---|
| The status is **Failed** with a checksum message | The download was corrupted or replaced. Click **Install** again. If it keeps failing, a proxy may be rewriting the download. |
| The status is **Failed** and the page names a server error or a network error | The server cannot reach `huggingface.co`. Allow it in the firewall or proxy, then wait: servers retry every minute. |
| Listen nodes still use keys after **Ready** | Reload the builder; the notice reads the current status. Check the test call timeline for `heard` lines. |
| Callers wait a long time for a reaction | The model is too heavy for the server. Choose the base model, or raise **Time to hear the answer** of the node if answers are cut off. |
| Callers are often not understood | Add the words they really say to the phrases of the spoken answers; they also help recognition. Line noise and speakerphones reduce accuracy. |
