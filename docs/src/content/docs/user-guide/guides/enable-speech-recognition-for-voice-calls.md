---
title: "Enable speech recognition for voice calls"
description: "Add language packs so voice calls understand spoken answers, and choose between TinyASR and Whisper."
---

Voice calls can listen to a spoken answer ("yes, I'm on it") as well as key presses. Checkstack recognizes speech **on your own server**. Nothing is sent to a cloud speech service. The programs ship in the Checkstack image; the speech models do not, so you install them once under [Voices](/checkstack/user-guide/guides/choose-speech-providers-for-voice-calls/).

Until you do, nothing breaks: **Listen** steps in your call flows fall back to key presses, exactly like **Ask for a key**.

## Which one to choose

| | **TinyASR** (recommended) | **Whisper** |
|---|---|---|
| Speed | Understands while the person speaks, so the reaction comes right after they stop. One CPU core is enough. | Starts when the person has stopped. One to several seconds. |
| Languages | 75, in packs of 30 to 40 MB. Add only the ones you need. | English, or one large model for many languages. |
| English product names | Often misheard | Better |
| Memory | About 100 MB per language pack while calls run | 250 to 900 MB |

You can install both. Where a TinyASR pack for the language of a call is installed, it is used; Whisper answers the other languages. To use another one for a language, choose it under **Default for spoken answers**. If you already use Whisper, nothing changes until you add a language pack.

## Before you start

- You need the permission to manage phone providers (administrators have it).
- The server needs free space in its **data volume** (`CHECKSTACK_DATA_DIR`, `/app/data` in the container image): about 50 MB per TinyASR language pack, 150 or 500 MB for Whisper. Keep that directory on a volume so a restart or an upgrade does not download the files again.
- The server must reach `huggingface.co` once per download, or you [upload the files](/checkstack/user-guide/guides/choose-speech-providers-for-voice-calls/) yourself.

## Add TinyASR language packs

1. Open **Settings > Organization > Voice calls > Voices** and find the **TinyASR** card.
2. If your call flows use languages whose pack is missing, click **Install ... language packs** at the top of the card.
3. To add another language, search for it and click **Install** next to its pack. A pack can hold several languages, such as French and German.

Each pack is added and removed on its own: **Uninstall** next to a pack removes only that one. Every server downloads its own copy, or one copy is shared through your storage for large files. The files come from the official `TelegramMessenger/TinyASR` repository on Hugging Face, pinned to one exact version, and each is checked against its SHA-256 checksum.

The flow builder also offers the pack of a language when a flow in that language listens to spoken answers.

If the card says **A program is missing on this server**, this installation has no `checkstack-tinyasr` (a custom image, or a development machine). Build it from `plugins/speech-tinyasr-backend/native` and set `TINYASR_PATH` to the binary.

## Whisper

### Choose a model

| Model | Size | Needs | Trade-off |
|---|---|---|---|
| **Whisper base, English only** | 148 MB | 1 or 2 CPU cores | About 3 times faster, a little less accurate on unusual words. Answers in 1 to 3 seconds on 2 cores. |
| **Whisper small, English only** | 488 MB | about 4 free CPU cores | More accurate. About 3 to 5 seconds on 4 cores, 5 to 7 seconds on 2 (measured on a fast Apple chip; a typical cloud core is slower). |
| **Whisper base, many languages** | 148 MB | 1 or 2 CPU cores | Needed for German calls. About as fast as base English. |
| **Whisper small, many languages** | 488 MB | about 4 free CPU cores | Needed for German calls, more accurate with names. |
| **Whisper small, many languages, compressed** | 190 MB | about 4 free CPU cores | The same results as small in our test, with a smaller download and about 600 MB of RAM instead of 900 MB. |

#### German calls

The English-only models cannot understand German. For a German call flow with a **Listen** step, choose a model for many languages. One such model serves your English flows too. On English it can be a little less accurate than the English-only model of the same size.

In a test with seven short German sentences from two synthetic voices, small and compressed small understood every sentence except the product name "Jellyfin"; base also misheard one word. Names of products and systems are often misheard, so put the words that matter into the phrases of the spoken answers. Real phone lines and real voices will be harder than this test.

The page marks the model that fits the CPU of your server with **Recommended for this server**. A caller waits for the answer to be understood, so on a small server choose the base model.

> [!NOTE]
> Several pods: the choice is shared by all of them. Every pod keeps its own copy of the model on its own data volume and downloads it by itself when it lacks it (also a pod that joins later), so a call on any pod can transcribe once that pod has its copy. If all pods mount the same data volume, one download is enough. The settings page shows how many instances are ready ("Ready on 2 of 3 instances") and what the others are doing. The page also reads the CPU limit of the container, not the cores of the machine, to recommend a model. The limit is read from the cgroup the server process runs in and its parents (the tightest quota wins), so a limit set on a Kubernetes pod or a parent cgroup is honored too. A pod that shuts down cleanly removes its own entry from the list; one that disappears without warning is dropped after 90 seconds.

### Install Whisper

1. Open **Settings > Organization > Voice calls > Voices** and find the **Whisper** card.
2. Pick a model under **Speech model**.
3. Click **Install**. The card lists every server with its state: **Not installed**, **Installing** with a percentage, **Ready** or **Failed** with the reason. You can leave the page. To change the model later, open **Change the speech model**, pick the other one and click **Switch model**; the old file is deleted.

To turn speech recognition off, click **Uninstall**. Calls stop understanding spoken answers and use key presses; every server deletes its copy.

Installing the model is the same mechanism as every other engine of the library: one shared setting, a checksum-verified download per server (or one download shared through your storage for large files), and no internet access needed when you [upload the files](/checkstack/user-guide/guides/choose-speech-providers-for-voice-calls/) yourself.

> [!NOTE]
> Upgrading from an earlier release: the model you had selected is imported into the library automatically at the first start, and a model file already on a server's disk is kept (it is checked against its SHA-256 and not downloaded again).

Checkstack downloads the model from its official source, the `ggerganov/whisper.cpp` repository on Hugging Face, pinned to one exact version, and compares its SHA-256 checksum with the pinned value before it is used. A file that does not match is deleted and the status says **Failed** and its reason; it is never used.

If the card says **A program is missing on this server**, the whisper.cpp program is missing from this installation (a custom image, or a development machine). In the official image it is already there. Build whisper.cpp yourself and set `WHISPER_CLI_PATH` to the `whisper-cli` binary.

## Check that it works

1. Build a flow with a **Listen** step (see [Call flows and the call builder](/checkstack/user-guide/concepts/call-flows/)).
2. Click **Test call**; the call goes to your own saved number.
3. When the prompt ends, say one of the phrases of a spoken answer.

The test call's timeline shows what was heard (`Heard "yes, I will take it"`) and the outcome.

## The assistant in calls

Two features of voice calls use an AI model: **assistant-written speech** and a **Listen** step in assistant mode. Both use **one AI connection that you choose** under **Settings > Organization > Voice calls > Assistant**. Calls never pick a connection on their own; with none chosen, assistant-written steps speak their fallback text and Listen steps match only their phrases.

Calls are metered like the AI chat. The **spend cap** of the chosen connection (**Settings > Integrations**) counts the tokens that calls use for the person being called, together with their chat use, and a person over the cap hears the fixed text instead. The per-user tool budget applies too. An answer must come in time: each step has its own time budgets (see [Call flows and the call builder](/checkstack/user-guide/concepts/call-flows/)), and past them the fallback text is spoken or the step asks again. The assistant never has more access than the person being called, and it can only read.

## Troubleshooting

| Symptom | What to check |
|---|---|
| The status is **Failed** with a checksum message | The download was corrupted or replaced. Click **Install** again. If it keeps failing, a proxy may be rewriting the download. |
| The status is **Failed** and the page names a server error or a network error | The server cannot reach `huggingface.co`. Allow it in the firewall or proxy, then wait: servers retry every minute. |
| Listen steps still use keys after **Ready** | Reload the builder; the notice reads the current status. Check the test call timeline for `heard` lines. |
| People wait a long time for a reaction | The model is too heavy for the server. Choose the base model, or raise **Time to hear the answer** of the node if answers are cut off. |
| A German word like "weiterleiten" is not matched | TinyASR may write it as two words; a phrase that is one long word matches them. Phrases of several short words must be said as written. |
| People are often not understood | Add the words they really say to the phrases of the spoken answers; they also help recognition. Line noise and speakerphones reduce accuracy. |
