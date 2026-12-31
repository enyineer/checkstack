//! `checkstack-tinyasr MODEL VAD`: one loaded language pack, several
//! recognitions at once, over stdin and stdout.
//!
//! It runs as its own process so that a crash of the library can never take the
//! server down. It opens no file but the two named and no network connection.
//!
//! Every frame, both ways, is `u32 LE payload length, u8 type, u32 LE session
//! id, payload`. The protocol is described and implemented a second time in
//! `../../src/protocol.ts`; change both together.

use std::collections::HashMap;
use std::ffi::{CStr, CString};
use std::io::{Read, Write};
use std::os::raw::{c_char, c_int};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::thread;

// Links the library; its C functions are declared below (see its tinyasr.h).
use tinyasr as _;

#[repr(C)]
struct Models {
    _private: [u8; 0],
}
#[repr(C)]
struct Session {
    _private: [u8; 0],
}
#[repr(C)]
struct FileRecognition {
    _private: [u8; 0],
}

unsafe extern "C" {
    fn tinyasr_load_file(asr: *const c_char, vad: *const c_char, err: *mut c_char, len: usize) -> *mut Models;
    fn tinyasr_lang_count(m: *const Models) -> u32;
    fn tinyasr_lang(m: *const Models, i: u32) -> *const c_char;
    fn tinyasr_session_new(
        m: *const Models,
        lang: *const c_char,
        clock: Option<extern "C" fn() -> f64>,
        beam: u32,
        low_cpu: c_int,
        err: *mut c_char,
        len: usize,
    ) -> *mut Session;
    fn tinyasr_session_push(s: *mut Session, pcm: *const f32, n: usize) -> *const c_char;
    fn tinyasr_session_finish(s: *mut Session) -> *const c_char;
    fn tinyasr_session_set_context(s: *mut Session, title: *const c_char, description: *const c_char, caption: *const c_char, score: f32);
    fn tinyasr_session_free(s: *mut Session);
    fn tinyasr_file_new(m: *const Models, lang: *const c_char, beam: u32, err: *mut c_char, len: usize) -> *mut FileRecognition;
    fn tinyasr_file_set_context(f: *mut FileRecognition, title: *const c_char, description: *const c_char, caption: *const c_char, score: f32);
    fn tinyasr_file_push(f: *mut FileRecognition, pcm: *const f32, n: usize);
    fn tinyasr_file_finish(f: *mut FileRecognition);
    fn tinyasr_file_next(f: *mut FileRecognition) -> *const c_char;
    fn tinyasr_file_free(f: *mut FileRecognition);
}

// Requests.
const OPEN: u8 = 1;
const AUDIO: u8 = 2;
const FINISH: u8 = 3;
const ABORT: u8 = 4;
// Answers.
const READY: u8 = 128;
const EVENTS: u8 = 129;
const RESULT: u8 = 130;
const ERROR: u8 = 131;

const MAX_FRAME: usize = 1 << 20;
const MAX_SESSIONS: usize = 8;
/** 120 s of 16 kHz 16-bit audio: longer than any answer on a call. */
const MAX_SESSION_BYTES: usize = 120 * 16_000 * 2;

/// The loaded pack. The library allows several recognitions of one model set on
/// different threads; each recognition stays on its own thread.
#[derive(Clone, Copy)]
struct Shared(*const Models);
unsafe impl Send for Shared {}

enum Message {
    Audio(Vec<u8>),
    Finish,
}

struct Open {
    sender: Sender<Message>,
    bytes: usize,
}

type Output = Arc<Mutex<std::io::Stdout>>;

fn send(out: &Output, kind: u8, id: u32, payload: &[u8]) {
    let mut out = out.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut head = [0u8; 9];
    head[..4].copy_from_slice(&(payload.len() as u32).to_le_bytes());
    head[4] = kind;
    head[5..].copy_from_slice(&id.to_le_bytes());
    // Nobody reads any more: the server is gone, so is our reason to run.
    if out.write_all(&head).and_then(|()| out.write_all(payload)).and_then(|()| out.flush()).is_err() {
        std::process::exit(0);
    }
}

fn samples(bytes: &[u8]) -> Vec<f32> {
    bytes.chunks_exact(2).map(|b| f32::from(i16::from_le_bytes([b[0], b[1]])) / 32768.0).collect()
}

/// The library's returned string (valid until its next call), copied.
unsafe fn text(pointer: *const c_char) -> Option<String> {
    if pointer.is_null() {
        None
    } else {
        Some(unsafe { CStr::from_ptr(pointer) }.to_string_lossy().into_owned())
    }
}

fn reason(buffer: &[u8]) -> String {
    let end = buffer.iter().position(|&b| b == 0).unwrap_or(buffer.len());
    String::from_utf8_lossy(&buffer[..end]).into_owned()
}

/// Words are recognized as they arrive; `EVENTS` carries the library's events.
fn live(model: Shared, out: &Output, id: u32, language: &CString, hints: &CString, messages: &Receiver<Message>) {
    let mut error = [0u8; 512];
    let session = unsafe {
        tinyasr_session_new(model.0, language.as_ptr(), None, 0, 1, error.as_mut_ptr().cast(), error.len())
    };
    if session.is_null() {
        send(out, ERROR, id, reason(&error).as_bytes());
        return;
    }
    if !hints.is_empty() {
        unsafe { tinyasr_session_set_context(session, hints.as_ptr(), std::ptr::null(), std::ptr::null(), 0.0) };
    }
    loop {
        match messages.recv() {
            Ok(Message::Audio(bytes)) => {
                let pcm = samples(&bytes);
                if let Some(events) = unsafe { text(tinyasr_session_push(session, pcm.as_ptr(), pcm.len())) } {
                    if events != "[]" {
                        send(out, EVENTS, id, events.as_bytes());
                    }
                }
            }
            Ok(Message::Finish) => {
                let events = unsafe { text(tinyasr_session_finish(session)) };
                send(out, RESULT, id, events.unwrap_or_else(|| "[]".into()).as_bytes());
                break;
            }
            // Aborted: the sender was dropped.
            Err(_) => break,
        }
    }
    unsafe { tinyasr_session_free(session) };
}

/// A whole recording: the library's more accurate pass. `RESULT` carries its pieces.
fn whole(model: Shared, out: &Output, id: u32, language: &CString, hints: &CString, messages: &Receiver<Message>) {
    let mut error = [0u8; 512];
    let file = unsafe { tinyasr_file_new(model.0, language.as_ptr(), 0, error.as_mut_ptr().cast(), error.len()) };
    if file.is_null() {
        send(out, ERROR, id, reason(&error).as_bytes());
        return;
    }
    if !hints.is_empty() {
        unsafe { tinyasr_file_set_context(file, hints.as_ptr(), std::ptr::null(), std::ptr::null(), 0.0) };
    }
    let mut pieces: Vec<String> = Vec::new();
    let drain = |pieces: &mut Vec<String>| {
        while let Some(json) = unsafe { text(tinyasr_file_next(file)) } {
            let inner = json.trim().trim_start_matches('[').trim_end_matches(']');
            if !inner.is_empty() {
                pieces.push(inner.to_string());
            }
        }
    };
    loop {
        match messages.recv() {
            Ok(Message::Audio(bytes)) => {
                let pcm = samples(&bytes);
                unsafe { tinyasr_file_push(file, pcm.as_ptr(), pcm.len()) };
                drain(&mut pieces);
            }
            Ok(Message::Finish) => {
                unsafe { tinyasr_file_finish(file) };
                drain(&mut pieces);
                send(out, RESULT, id, format!("[{}]", pieces.join(",")).as_bytes());
                break;
            }
            Err(_) => break,
        }
    }
    unsafe { tinyasr_file_free(file) };
}

fn fail(message: &str) -> ! {
    eprintln!("{message}");
    std::process::exit(2);
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let [_, model_path, vad_path] = args.as_slice() else {
        fail("usage: checkstack-tinyasr MODEL VAD");
    };
    let path = |value: &str| CString::new(value).unwrap_or_else(|_| fail("a path contains a null byte"));
    let mut error = [0u8; 512];
    let models = unsafe {
        tinyasr_load_file(path(model_path).as_ptr(), path(vad_path).as_ptr(), error.as_mut_ptr().cast(), error.len())
    };
    if models.is_null() {
        fail(&reason(&error));
    }
    let model = Shared(models);
    let out: Output = Arc::new(Mutex::new(std::io::stdout()));
    let languages: Vec<String> = (0..unsafe { tinyasr_lang_count(models) })
        .filter_map(|i| unsafe { text(tinyasr_lang(models, i)) })
        .collect();
    send(&out, READY, 0, languages.join(",").as_bytes());

    let mut open: HashMap<u32, Open> = HashMap::new();
    let finished: Arc<Mutex<Vec<u32>>> = Arc::default();
    let mut input = std::io::stdin().lock();
    loop {
        let mut head = [0u8; 9];
        if input.read_exact(&mut head).is_err() {
            return;
        }
        let length = u32::from_le_bytes([head[0], head[1], head[2], head[3]]) as usize;
        let kind = head[4];
        let id = u32::from_le_bytes([head[5], head[6], head[7], head[8]]);
        if length > MAX_FRAME {
            fail("a frame is too large");
        }
        let mut payload = vec![0u8; length];
        if input.read_exact(&mut payload).is_err() {
            return;
        }
        for done in finished.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).drain(..) {
            open.remove(&done);
        }
        match kind {
            OPEN => {
                if open.len() >= MAX_SESSIONS || open.contains_key(&id) {
                    send(&out, ERROR, id, b"too many recognitions at once");
                    continue;
                }
                // mode byte, language, newline, comma separated hints
                let is_live = payload.first() == Some(&0);
                let rest = String::from_utf8_lossy(payload.get(1..).unwrap_or_default()).into_owned();
                let (language, hints) = rest.split_once('\n').unwrap_or((rest.as_str(), ""));
                let (Ok(language), Ok(hints)) = (CString::new(language), CString::new(hints)) else {
                    send(&out, ERROR, id, b"invalid request");
                    continue;
                };
                let (sender, receiver) = channel();
                let (output, ended) = (Arc::clone(&out), Arc::clone(&finished));
                thread::spawn(move || {
                    let model = model;
                    if is_live {
                        live(model, &output, id, &language, &hints, &receiver);
                    } else {
                        whole(model, &output, id, &language, &hints, &receiver);
                    }
                    ended.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).push(id);
                });
                open.insert(id, Open { sender, bytes: 0 });
            }
            AUDIO => {
                if let Some(session) = open.get_mut(&id) {
                    session.bytes += payload.len();
                    if session.bytes > MAX_SESSION_BYTES {
                        send(&out, ERROR, id, b"the recording is too long");
                        open.remove(&id);
                    } else {
                        // A session that failed to open has stopped listening.
                        let _ = session.sender.send(Message::Audio(payload));
                    }
                }
            }
            FINISH => {
                if let Some(session) = open.remove(&id) {
                    let _ = session.sender.send(Message::Finish);
                }
            }
            ABORT => {
                open.remove(&id);
            }
            _ => fail("unknown request"),
        }
    }
}
