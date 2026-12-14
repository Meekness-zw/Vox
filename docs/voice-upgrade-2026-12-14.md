# Vox voice upgrade and verification report

14 December 2026 · Local implementation · Baseline `3386392cb7425f8d54141dd429f05b9743cf5ba5`

## 1. Executive summary

The working tree matched the audited commit at the start. The changes cover the dashboard Drop and authenticated embed, their native and backup audio paths, the shared voice worker, and client telephone behavior. The public website demo and strategy meeting remain separate surfaces. No production release, billed voice session, customer calls, database migration or new dependency was used.

The main reproduced defect was long muting after someone spoke over the assistant. For six seconds of sustained synthetic input, release went from 3,300 ms to 360 ms. For 30 seconds it went from 15,300 ms to 360 ms. The rendered Drop closed during speech, work, initialization, guest demo and fallback. It stayed closed through the observation interval. The strongest remaining unknown is what people hear on real speakers when the model starts speaking during a hesitation.

## 2. Root causes and scope of evidence

- The Live detector added one for every strong sample and removed two on quiet samples. It extended the nominal 350 ms hold during that decay. Its counter is now capped at three. Only a qualifying speech sample renews the hold.
- A provisional introduction could become permanent in Live while the UI rejected the final sentence. That mismatch blocked speech and tools. The adapter now owns that decision. The UI receives pending, reject or accept.
- Model turn completion and caption finalization were conflated in tuning discussions. GPT-Live controls speech timing. The 650 ms callback is still a caption stability check. It does not set the provider's silence threshold.
- The backup recognizer could finish a tentative turn on browser `onend`. A failed Scribe connection during the greeting could also leave the backup speaking without a listener. The Chrome test exposed the latter.
- Independent text, audio and work lifetimes allowed generated text to outrun playback. Browser closures could leave recognition retries, recording callbacks and fallback audio resources alive. A later correction could leave an earlier read eligible to speak.
- Worker instructions encouraged finishing an old point after interruption, and fixed lookup and thinking phrases competed with natural replies. No claim is made that these rules caused every stock phrase the user heard.

## 3. Requirement status

“Verified” here refers only to the specific local evidence stated. Provider speech quality and physical device latency require live verification.

| Requirement | Status | Evidence and limits |
|---|---|---|
| Revision, provider routing and diagnostics | IMPLEMENTED AND VERIFIED | Source and local runtime tests cover both negotiated protocols, attribution and fallback. The protocol in a previously reported production conversation remains unknown. |
| Sustained speech and bounded release | IMPLEMENTED AND VERIFIED | Seven durations with and without continuing playback. Every release occurred at the first 30 ms poll after the 350 ms hold. |
| Soft speech and echo resistance | IMPLEMENTED BUT REQUIRES LIVE VERIFICATION | Adaptive energy, hysteresis, leakage estimate and correlated-frame rejection. Synthetic tests include short transients and direct echo. Delayed room reflections remain uncertain. |
| Session lifecycle, stale callbacks and end commands | IMPLEMENTED AND VERIFIED | Shared closure, rejected partials and stale events, synthetic tracks, rendered React Drop and 60-second observation. Physical mic indicator and remote session billing require device/provider checks. |
| Cross-transport control | PARTIALLY IMPLEMENTED | Shared controller owns session, request lifetime, revisions, timers and telemetry. Audio adapters still own media-specific state. Provider-internal speech timing cannot be centralized locally. |
| Patient listening, false starts and stuttering | IMPLEMENTED BUT REQUIRES LIVE VERIFICATION | Three settings, bounded in-session timing adaptation, disfluency tests and timed replay. Native endpoint accuracy is unmeasured. |
| Local interruption and synthesis cleanup | IMPLEMENTED AND VERIFIED | Synthetic browser mute transitions, WebRTC event replay, late PCM rejection and scheduled-source cancellation. |
| Cancellation of a specific GPT-Live spoken response | BLOCKED BY A SPECIFIC TECHNICAL LIMITATION | The inspected Live protocol exposes continuous speech without Realtime-style response IDs or per-response cancel and buffer-clear events. Local suppression and stop instructions cannot prove provider cancellation. |
| Supportive acknowledgements, stop and wait | IMPLEMENTED BUT REQUIRES LIVE VERIFICATION | Whole-utterance tests, optional native cues, silence on explicit wait, fallback pause/resume and tool-free Realtime continuation. Realtime may already have cancelled its first generation. |
| Corrections and consequential actions | PARTIALLY IMPLEMENTED | Tests cover corrected wording, stale work, reordering and duplicates. Existing server nonce claims and confirmation checks remain. Real account outcomes and model interpretation were not exercised. |
| Personality, emotional transitions and delivery | IMPLEMENTED BUT REQUIRES LIVE VERIFICATION | Runtime prompt assembly, removal of automatic work cues, update to the client voice and phrase tests. No human listening panel. |
| Short-term memory and partial replies | PARTIALLY IMPLEMENTED | Browser context marks interrupted output conservatively. Twilio persistence waits for marks on native output. No exact word-to-ear cursor exists on the mixed WebRTC stream. |
| Guest introduction and demo boundary | IMPLEMENTED AND VERIFIED | Accepted, rejected, delayed and interrupted introductions in local replay. Fresh demo peer without private history or workspace tools. |
| Reliable identification of multiple people | BLOCKED BY A SPECIFIC TECHNICAL LIMITATION | One mixed microphone lacks authenticated participant tracks. Names and context are conversational hints only. |
| Zimbabwean English, Shona and mixed speech | IMPLEMENTED BUT REQUIRES LIVE VERIFICATION | Language hints, native instructions, English and Shona cue text. No representative consented regional audio was available. |
| ElevenLabs streaming and voice preservation | IMPLEMENTED BUT REQUIRES LIVE VERIFICATION | Existing voice choices and tuning retained. Phrase boundaries, normalization and queue cancellation tested locally. Matched listening evaluation remains open. |
| End-to-end performance and provider comparison | PARTIALLY IMPLEMENTED | Local gate comparison on matched synthetic signals. No provider inference, acoustic loopback or time-to-first-audible-reply measurements. |

## 4. Conversation architecture and runtime routing

`AssistantOrb` creates one `ConversationController`. A new session gets a new number and abort signal. Turn IDs and immutable revisions identify the current input. Response generation changes invalidate work independently of the session. Termination invalidates the generation before closing resources. Reopening creates a fresh owner.

```mermaid
flowchart TD
    UI[Drop or embed] --> Controller[Session owner and timing events]
    Controller --> SDP[Authenticated SDP negotiation]
    SDP --> Live[Live WebRTC plus session.started]
    SDP --> RT[Realtime WebRTC plus channel open]
    SDP --> Backup[Scribe or browser recognition or recorded input]
    Live --> Gate[Local microphone and remote audio meter]
    RT --> Gate
    Gate --> Speaker[Remote speaker and suppression]
    Live --> Input[Caption revisions and guest decisions]
    RT --> Input
    Backup --> Input
    Input --> Close[Verified user end command and shared teardown]
    Input --> Demo[Fresh isolated demo peer]
    Input --> Work[Eligible private work and confirmation checks]
    Work --> Live
    Work --> RT
    Work --> TTS[ElevenLabs stream or clips or browser voice]
    TTS --> Speaker
```

The signed-in route reads the negotiated protocol from the voice service. The browser uses the SDP response header and waits for the corresponding readiness event. The UI identifies Live, Realtime or backup. A provider switch or successful health check alone cannot attribute a live call.

Controller phases cover inactive, connecting, listening, speaking, user speech, hesitation, pending completion, overlap, interruption, thinking, ending and disconnection. Timing events use `performance.now()`. Local observers can subscribe to `vox:voice-timing` on the page window. The detail contains only event type, monotonic time, local session, turn, revision, response counters and available protocol. No raw audio, user text, provider identifiers or credentials are included. No telemetry collector is installed. Media events are estimates where playback is inferred. Stream start, response start, receipt, scheduling, playback estimate, suppression, interruption, tool work, provider cancellation and acknowledgements where available, teardown and visible collapse have distinct meanings. A cancelled server generation, a muted element and a listener hearing silence are different measurements.

## 5. Interruption, playback and history

- Both native adapters meter the mic and remote stream every 30 ms through Web Audio when supported. Three eligible samples trigger local mute before a transcript. Relative noise floor, a lower sensitivity floor, a lower threshold while active, an adaptive output-leak estimate and frame correlation reduce false triggers. No classification call runs in this path.
- GPT-Live receives the mic continuously. An explicit stop holds local output, invalidates delegated work and sends a stop instruction. Unfinished text can temporarily hold playback. Media can advance while muted. There is no assumption that `session.close` or mute acknowledges a particular cancelled utterance. See [Managing GPT-Live sessions](https://developers.openai.com/api/docs/guides/live-conversations) and [GPT-Live migration](https://developers.openai.com/api/docs/guides/live-migration).
- Realtime uses semantic VAD and the provider's automatic interruption. Manual cancellation can send `response.cancel` followed by `output_audio_buffer.clear`. Old response IDs are rejected. A short supportive cut-in can request continuation with tools disabled. See [Realtime conversations](https://developers.openai.com/api/docs/guides/realtime-conversations) and [Realtime client events](https://developers.openai.com/api/reference/resources/realtime/client-events).
- Backup speech pauses output provisionally. On a confirmed interruption, outstanding clip requests, queued clips, PCM sources, sockets and owned browser speech are stopped or invalidated. The microphone listener remains available where the browser supports it. Browser synthesis is a shared browser API. Ownership checks avoid cancelling unrelated output in the ordinary case, but browsers do not offer selective queue cancellation.
- The Drop retains existing transcript display and reflection boundaries. Context for an interrupted answer uses an uncertainty marker instead of assuming a financial figure was heard. This can lose useful unplayed content. Native telephone audio continues using Twilio clear and mark-based truncation. Assistant transcript persistence now waits for outstanding marks. An interruption discards the unacknowledged transcript. This still does not prove human comprehension.

## 6. Adaptive turn-taking

The customization panel offers Fast, Natural and Patient for the next conversation. Native listening cues can be turned off there. The settings use the existing local Drop preference store. No additional personal profile is created.

| Signal | Fast | Natural | Patient |
|---|---:|---:|---:|
| Clear turn, browser timer | 370 ms | 520 ms | 690 ms |
| Incomplete phrase | 850 ms | 1,150 ms | 1,450 ms |
| False start or hesitation | 1,600 ms | 2,050 ms | 2,400 ms |
| Searching for words | 3,000 ms | 3,400 ms | 3,900 ms |
| Realtime semantic eagerness | high | auto | low |

The controller can extend incomplete budgets by up to 300 ms from observed pause/resumption gaps within a session. Scribe deducts its configured 600 ms silence from the fragment wait. Clear native turns do not pay an extra browser completion timer. Live gets pacing guidance and local suppression, with provider-owned turn decisions. Explicit wait commands yield silence. A complete question followed by a filler can still be complete. Processing retains negation, emphasis and repeated numbers. The phone backup can wake its incomplete-turn wait as soon as new speech is decoded.

## 7. Corrections, business safety and guest privacy

The original wording stays in the transcript. A separate quoted correction hint can point out the latest revision to the worker. It never rewrites a signed tool argument or authorizes a write. A Live delegation snapshots a stable user row. New words can supersede queued work or invalidate an earlier read. Realtime waits for matching ASR on a tool race and fails closed on absent input. Superseded read requests propagate abort signals to the server and model fetches. A database call already in progress may still finish.

Native approval stays on screen. A simple acknowledgment cannot confirm a backup proposal. Clear confirmation and existing destructive-action checks remain. Confirmed work keeps its existing nonce, result recording and audit behavior. A submitted operation can finish after interruption. The client can retain a verified status without playing a stale result. Missing results remain unverified. A duplicate in progress no longer claims success. Existing database-backed idempotency requires the configured database and event table. No synthetic test proves exactly-once execution across an external system or process crash.

Guest matching is provisional. Private work and audio are blocked while ambiguous. A fuller caption can reject “Meet my client tomorrow” or “This is my client's invoice”. Live rechecks after a stable introduction, with a four-second bound. An accepted invitation creates a new session without private memory, pending approvals or workspace delegation. A demo connection failure cannot silently enter private backup. Manual Client demo remains the safest way to establish the boundary before anyone else joins. The system cannot authenticate speakers by sound alone.

## 8. Voice, personality and multilingual behavior

The actual native prompt, dashboard worker and Python bot prompt address specific jokes, quick reactions, calm responses to serious concerns, respectful disagreement, appropriate length, correction handling, not completing sentences, remaining silent during asides, and not turning every answer into a question. The worker no longer injects random spoken thinking and lookup lines. A native listening cue is optional, context-dependent and generated by the model. The application does not play competing filler clips. Selected voices, agent-specific instructions, roles, handoff logic and business approvals remain in place.

Realtime transcription receives regional vocabulary context without a forced language. Scribe receives a short first-chunk hint. Browser fallback uses the browser's English or Shona locale where available, otherwise Zimbabwean English. Browser language support varies. Existing client language and explicit switching rules remain authoritative.

ElevenLabs remains on chained paths. Browser streaming still uses the configured voice, default `eleven_flash_v2_5`, PCM16 at 24 kHz, stability 0.45, similarity 0.8, style 0.1, speaker boost, pace-derived speed and the 120/160/250/290 generation schedule. Clip and phone voice settings were preserved. The first scheduled PCM lead changed from 65 to 40 ms. That reduces the configured scheduling lead by 25 ms. The acoustic effect remains unmeasured. The phrase splitter avoids decimals and honorifics, can start at a long clause, and cleans links, markup, unambiguous dollar amounts and ISO dates. See [ElevenLabs streaming TTS](https://elevenlabs.io/docs/eleven-api/guides/how-to/websockets/realtime-tts) and [Scribe streaming context](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/transcripts-and-commit-strategies).

## 9. End Chat

The application action `end_conversation` is authorized from a direct, final, user-originated utterance. Matching is anchored and rejects quoted examples, negations and questions about the feature. The browser rejects uncertain or interim commands. Live provides deltas, so finality is inferred from stable text and mic quiet. Very late continuations can still be ambiguous. The model's UI tool alone cannot authorize closure. Stop and Wait leave the session available.

Manual close, confirmed end commands, idle and intentional programmatic endings use the shared session disposal path. It enters ending, invalidates request ownership, cancels timers and reads, stops queued speech and recognition, tears down recording tracks, audio nodes, fallback loopback peers, sockets, native mic and remote media, and closes the native channel and peer. Live close is queued without making the UI wait for a provider acknowledgement. Pending voice proposals and transient state are cleared. Existing private history reflection runs asynchronously and demo history is cleared. The Drop collapses and requires a new explicit open. No global application logout or unrelated microphone shutdown is performed.

## 10. Reproducible checks and results

| Command | Result |
|---|---|
| `npm test` | Passed. Core, existing conversation and new voice suites plus 49 Python tests. |
| `npm run test:voice:browser` | Passed 14 checks in the final run. All 14 synthetic mic tracks ended. The harness observed 60,101 ms of inactivity, zero automatic reactivations, zero business confirmation requests and a successful explicit reopen. |
| `node_modules/.bin/tsc --noEmit` | Passed. The production build also passed its own TypeScript check. |
| ESLint on changed TypeScript and test scripts | Passed with `--max-warnings 0` across all modified and new TypeScript and JavaScript files. |
| `npm run lint` | 33 errors and 4 warnings, all in 10 unchanged chart files under `src/components/charts`. Chart changes are outside this upgrade. |
| `npm run build` | Passed with `CIRCLE_NODE_TOTAL=2 RAYON_NUM_THREADS=2 NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=3328 npm run build`. Generated 55 of 55 pages. The first run hit the default Node heap limit during type checking. Build bundles created for verification were removed afterward due to low free space. |
| `git diff --check` | Passed. |

Runtime checks used Node 22.23.3, TypeScript 5.9.3, React 19.2.4, Next.js 16.2.12, Python 3.9.6, FastAPI 0.128.8, HTTPX 0.28.1 and websockets 15.0.1. The voice protocols are used directly via HTTP, WebRTC and WebSockets. No OpenAI or ElevenLabs client SDK upgrade was required.

The Node suite exercises positive, negated, quoted, uncertain and wrong-origin end commands, repeated words and digits, incomplete thoughts, explicit waits, regional text, phrase splitting, source cancellation, delayed callbacks, ordered and out-of-order tool events, guest acceptance and rejection, private isolation, duplicate IDs and same-row corrections. The Python tests cover speech/acknowledgment classification, pause continuation and telephone mark/truncation behavior. The Chrome harness runs the actual React component and voice helpers against a local test server, synthetic Web Audio tracks, mocked signaling and model responses, and test doubles for browser recognition, synthesis, styling and routing. No recording is made. It checks rendered controls, track states, closed connections, silence at the element level, late events, duplicate closure, a fresh open and an idle observation. The simulated peer does not exercise real WebRTC jitter, packet loss, billing or the remote microphone indicator.

## 11. Measurements and target gaps

| Prior loud input | Original local release | Updated local release |
|---:|---:|---:|
| 100 ms | 360 ms | 360 ms |
| 500 ms | 570 ms | 360 ms |
| 1 s | 810 ms | 360 ms |
| 3 s | 1,800 ms | 360 ms |
| 6 s | 3,300 ms | 360 ms |
| 10 s | 5,310 ms | 360 ms |
| 30 s | 15,300 ms | 360 ms |

This is an in-memory replay of `Floor.sample` at 30 ms intervals with mic and output RMS 0.04. The interval runs from the last strong sample to the first unmuted poll. Each case ran with output stopped and continuing, giving 14 measurements per implementation. In the revised detector, 30 synthetic soft-input onset offsets after room calibration produced median 74.5 ms and nearest-rank p95 88 ms to the gate decision. These figures exclude device, network and browser scheduling delays.

**Matched browser gate replay.** Chrome 158 rendered the Drop with a synthetic 550 Hz output and 330 Hz microphone signal. The harness sampled the speaker element every 15 ms. Each adapter received ten identical onset trials per run. This compares the browser adapters. The providers were simulated and the trials did not exercise model judgement.

| Chrome run | Adapter | n | Median to local mute | Nearest-rank p95 |
|---|---|---:|---:|---:|
| First matched run | Live | 10 | 112 ms | 116 ms |
| First matched run | Realtime | 10 | 97 ms | 117 ms |
| Final matched run | Live | 10 | 96.5 ms | 112 ms |
| Final matched run | Realtime | 10 | 110 ms | 115 ms |

Timing varied across runs and the ordering of the medians reversed. These samples do not justify preferring one model over the other. The final speaking-and-close scenario also observed local mute at 111 ms in one separate trial.

These figures describe local suppression. They cannot establish the acoustic median below 150 ms or p95 below 300 ms, less than 100 ms stale sound, or warm first audible reply below 800 ms median and 1.5 s p95. The old checkout had no matched first-audible baseline. The 13 stop phrases and 11 supportive cues matched their expected text classes. All 23 scripted hesitation endings selected at least 1,500 ms. Six correction examples retained the corrected candidate. These deterministic examples cannot establish 99% stop compliance, below 5% premature response or false interruption rates, or 95% correct business outcomes. No live customer data, payments, transfers or production writes were used. Real-world error rates and demo privacy under unanticipated speech remain unverified. Offline tests made no real writes.

## 12. Exact file inventory

| Files | Change |
|---|---|
| `src/lib/assistant/conversation-controller.ts` | New session controller, lifecycle, metrics and verified close action |
| `src/components/dashboard/assistant-orb.tsx` | Session integration, end handling, fallback ownership, result reconciliation, playback and history |
| `src/components/dashboard/drop-style.tsx` | Patience and native listening-cue controls |
| `src/lib/assistant/live-conversation.ts` | Bounded detector, shared meter, Live caption, guest, suppression and delegation logic |
| `src/lib/assistant/realtime.ts` | Negotiation, media control, tool ownership, client-event handling and cleanup |
| `src/lib/assistant/voice-conversation.ts` | Personality, social cues, introduction and guest name handling |
| `src/lib/voice/turn-taking.ts` | Completion classes, interjections, timing profiles, correction evidence |
| `src/lib/assistant/ears.ts` | Scribe capture, first-chunk context, fragment timing and disposal |
| `src/lib/assistant/live-voice.ts` | PCM playback, phrase scheduling, speech formatting and stale-packet rejection |
| `src/lib/assistant/echo-route.ts` | Abortable call-audio setup and local peer disposal |
| `src/lib/assistant/engine.ts` and `src/lib/assistant/ui-tools.ts` | Worker instructions, progress behavior, confirmation outcomes and end-tool description |
| `src/app/api/assistant/realtime/route.ts` | Validated conversation preferences and native prompts |
| `src/app/api/assistant/route.ts` and `src/lib/python-bot.ts` | Read cancellation propagation and voice negotiation inputs |
| `bot-service/app/main.py` and `bot-service/app/phone.py` | Telephone backup overlap and adaptive incomplete-turn behavior |
| `bot-service/app/realtime.py` and `bot-service/app/realtime_phone.py` | Realtime configuration, prompt and telephone playout reconciliation |
| `scripts/test-conversation.mjs`, `scripts/test-voice.mjs`, `scripts/test-voice-browser.mjs` | Node resolution update, new replay suite and offline Chrome integration |
| `bot-service/tests/test_conversation.py` and `bot-service/tests/test_realtime.py` | Additional phone and configuration regressions |
| `package.json` | Test script registration |
| `docs/voice-upgrade-2026-12-14.md` | This implementation report |

## 13. Configuration and manual verification

No new environment variables or credentials are required for the application. Free up local disk space before another full build. The test volume had under 300 MiB available after cleanup. The browser harness uses installed Chrome. Set `CHROME_PATH` if the executable is elsewhere. Preserve the currently configured identities and service switches. For a controlled comparison on an authorized staging instance, keep `VOX_REALTIME_DROP` on. Run with `VOX_LIVE_DROP` on, then off to request Realtime. Check the actual connected protocol after every open. Leave `VOX_REALTIME_CALLS` at the intended telephone setting. Use a non-sensitive test workspace and approved synthetic data.

1. Run the offline tests above. Start the local application and matching bot service with the existing development configuration. For live trials, obtain authorization for any provider charges before placing calls.
2. In the customization panel, choose Natural and open the Drop. Repeat with Patient and Fast. Check the connected protocol text. For local diagnostics subscribe to `window.addEventListener("vox:voice-timing", e => console.table(e.detail))` in the Drop frame. Do not log authentication, audio or raw user speech.
3. With both a headset and laptop speakers, pause for 1.5 seconds after “I want you to create”, then say “an invoice for James”. Repeat “I, I, I” and search for words. Expect one coherent request and no execution without confirmation.
4. Interrupt a long explanation softly, then firmly. Compare “mm-hmm”, “No”, “Wait”, “give me a moment” and “actually last month”. Interrupt before a financial figure is spoken, then resume. Check the resumed content and any pending approval.
5. Introduce a fictional guest in two parts. Verify one greeting, silence on “Sarah, please close the door”, no private context and no tools in demo. Test both false introductions and a request spoken by the guest. Do not use real private records for a shared-room test.
6. Use a light joke followed by serious payroll concern. Check whether humor stops immediately. Include local names, Shona and mixed speech with consenting regional speakers. Score meaning and clarification independently from accent.
7. Try “End chat” while listening, speaking, thinking and looking up data. Check the collapsed button, microphone indicator, track end, closed peer and no restart for a minute. Reopen explicitly. Repeat with backup and guest demo. Ask “What happens when I say end chat?” and verify the Drop stays open.
8. Measure end-of-intent to first audible output and onset-to-silence from consented loopback audio with timestamped markers. Use identical clips on both negotiated paths. Report device, language, noise, transport, sample size, median, p95 and errors. Review only verified operation outcomes and fail a trial on any unauthorized disclosure or duplicate write.

## 14. Rollback and outstanding verification

Before any rollout, record the tested application and Python revisions together. The local changes are uncommitted. Save the exact patch, including new files, in a dedicated revision before publishing. To revert a release, redeploy the last known-good web and Python builds together or revert only the upgrade commit. The audited baseline is `3386392cb7425f8d54141dd429f05b9743cf5ba5`. No data rollback is required. Do not reverse completed business operations as part of a voice rollback. The previous client ignores the extra local preference fields. Disabling Live selects the existing Realtime branch where available, and does not revert shared code.

The remaining evaluation depends on approved live audio, real hardware, configured provider models and representative clients. This implementation does not establish parity with ChatGPT's private voice system.
