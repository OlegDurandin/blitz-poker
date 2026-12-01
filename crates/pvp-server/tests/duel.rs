//! End-to-end: a real server on a random port and artificial clients over
//! WebSocket, signed in with genuinely signed (test-key) VK parameters.

use futures_util::{SinkExt, StreamExt};
use pvp_server::config::Config;
use pvp_server::hub::Hub;
use pvp_server::room::Timings;
use pvp_server::store::Store;
use serde_json::{Value, json};
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

const APP_ID: u64 = 54872714;
const SECRET: &str = "test-secret";
const TG_TOKEN: &str = "123456:test-bot-token";
const ORIGIN: &str = "https://prod-app54872714-x.pages-ac.vk-apps.ru";

fn config(db: &str) -> Config {
    Config {
        bind: "127.0.0.1:0".parse().unwrap(),
        app_id: APP_ID,
        app_secret: SECRET.into(),
        tg_bot_token: Some(TG_TOKEN.into()),
        db_path: db.into(),
        allowed_origins: vec![".vk-apps.ru".into()],
        launch_max_age_secs: 86_400,
        dev_auth: false,
        guest_auth: true,
        timings: Timings {
            hand_pause_ms: 50,
            runout_pause_ms: 50,
            bot_think_ms: 10,
            ..Timings::default()
        },
    }
}

struct Server {
    addr: SocketAddr,
    task: tokio::task::JoinHandle<()>,
    ticker: tokio::task::JoinHandle<()>,
}

async fn start(db: &str) -> Server {
    let cfg = config(db);
    let hub = Arc::new(Hub::new(cfg, Store::open(db).unwrap()));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let t = hub.clone();
    let ticker = tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_millis(20)).await;
            t.tick();
        }
    });
    let task = tokio::spawn(async move {
        axum::serve(listener, pvp_server::server::router(hub))
            .await
            .unwrap();
    });
    Server { addr, task, ticker }
}

impl Server {
    fn stop(self) {
        self.task.abort();
        self.ticker.abort();
    }
}

/// Minimal HTTP/1.1 POST; returns (status, json body).
async fn post(addr: SocketAddr, path: &str, body: &Value, bearer: Option<&str>) -> (u16, Value) {
    request(addr, "POST", path, body, bearer).await
}
async fn get(addr: SocketAddr, path: &str, bearer: Option<&str>) -> (u16, Value) {
    request(addr, "GET", path, &Value::Null, bearer).await
}
async fn request(
    addr: SocketAddr,
    method: &str,
    path: &str,
    body: &Value,
    bearer: Option<&str>,
) -> (u16, Value) {
    let body = body.to_string();
    let auth = bearer
        .map(|b| format!("Authorization: Bearer {b}\r\n"))
        .unwrap_or_default();
    let req = format!(
        "{method} {path} HTTP/1.1\r\nHost: test\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n{auth}\r\n{body}",
        body.len()
    );
    let mut s = TcpStream::connect(addr).await.unwrap();
    s.write_all(req.as_bytes()).await.unwrap();
    let mut out = String::new();
    s.read_to_string(&mut out).await.unwrap();
    let status = out[9..12].parse().unwrap();
    let json = out
        .split_once("\r\n\r\n")
        .map(|(_, b)| serde_json::from_str(b).unwrap_or(Value::Null))
        .unwrap_or(Value::Null);
    (status, json)
}

fn launch(user: u64) -> String {
    pvp_server::vk::signed_query(
        &[
            ("vk_user_id", &user.to_string()),
            ("vk_app_id", &APP_ID.to_string()),
            ("vk_ts", &(pvp_server::hub::now_ms() / 1000).to_string()),
            ("vk_platform", "desktop_web"),
        ],
        SECRET.as_bytes(),
    )
}

type Ws = WebSocketStream<MaybeTlsStream<TcpStream>>;

struct Client {
    addr: SocketAddr,
    session: String,
    ws: Ws,
    /// Every text frame received.
    seen: Vec<String>,
}

async fn open_ws(addr: SocketAddr, ticket: &str, origin: &str) -> Result<Ws, u16> {
    let mut req = format!("ws://{addr}/ws?ticket={ticket}")
        .into_client_request()
        .unwrap();
    req.headers_mut().insert("Origin", origin.parse().unwrap());
    match tokio_tungstenite::connect_async(req).await {
        Ok((ws, _)) => Ok(ws),
        Err(tokio_tungstenite::tungstenite::Error::Http(resp)) => Err(resp.status().as_u16()),
        Err(e) => panic!("{e}"),
    }
}

impl Client {
    async fn login(addr: SocketAddr, user: u64, name: &str) -> Client {
        let (status, body) = post(
            addr,
            "/api/auth",
            &json!({ "launch_params": launch(user), "name": name }),
            None,
        )
        .await;
        assert_eq!(status, 200, "{body}");
        let ws = open_ws(addr, body["ticket"].as_str().unwrap(), ORIGIN)
            .await
            .unwrap();
        let mut c = Client {
            addr,
            session: body["session"].as_str().unwrap().into(),
            ws,
            seen: vec![],
        };
        c.until(|m| m["type"] == "welcome").await;
        c
    }

    /// From Telegram: signs in with `initData` signed for the bot.
    async fn login_telegram(addr: SocketAddr, user_id: u64, first_name: &str) -> Client {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs()
            .to_string();
        let user = json!({ "id": user_id, "first_name": first_name }).to_string();
        let init_data = pvp_server::telegram::signed_init_data(
            &[("user", &user), ("auth_date", &now)],
            TG_TOKEN,
        );
        let (status, body) = post(
            addr,
            "/api/auth",
            // The client's name is ignored: Telegram's signed one wins.
            &json!({ "tg_init_data": init_data, "name": "подделка" }),
            None,
        )
        .await;
        assert_eq!(status, 200, "{body}");
        let ws = open_ws(addr, body["ticket"].as_str().unwrap(), ORIGIN)
            .await
            .unwrap();
        let mut c = Client {
            addr,
            session: body["session"].as_str().unwrap().into(),
            ws,
            seen: vec![],
        };
        c.until(|m| m["type"] == "welcome").await;
        c
    }

    /// Outside VK: signs in with a browser-kept guest key.
    async fn login_guest(addr: SocketAddr, key: &str, name: &str) -> Client {
        let (status, body) = post(
            addr,
            "/api/auth",
            &json!({ "guest_key": key, "name": name }),
            None,
        )
        .await;
        assert_eq!(status, 200, "{body}");
        let ws = open_ws(addr, body["ticket"].as_str().unwrap(), ORIGIN)
            .await
            .unwrap();
        let mut c = Client {
            addr,
            session: body["session"].as_str().unwrap().into(),
            ws,
            seen: vec![],
        };
        c.until(|m| m["type"] == "welcome").await;
        c
    }

    /// Reconnects with a fresh ticket from the session.
    async fn reconnect(&mut self) {
        let (status, body) = post(self.addr, "/api/ticket", &json!({}), Some(&self.session)).await;
        assert_eq!(status, 200);
        self.ws = open_ws(self.addr, body["ticket"].as_str().unwrap(), ORIGIN)
            .await
            .unwrap();
        self.until(|m| m["type"] == "welcome").await;
    }

    async fn send(&mut self, mut msg: Value) {
        msg["v"] = json!(1);
        self.ws
            .send(Message::Text(msg.to_string().into()))
            .await
            .unwrap();
    }

    async fn next(&mut self) -> Value {
        loop {
            let frame = tokio::time::timeout(Duration::from_secs(5), self.ws.next())
                .await
                .unwrap_or_else(|_| {
                    let tail: Vec<&String> = self.seen.iter().rev().take(2).collect();
                    panic!("no message within 5 s; last seen: {tail:#?}")
                })
                .expect("socket open")
                .expect("frame");
            if let Message::Text(t) = frame {
                self.seen.push(t.to_string());
                return serde_json::from_str(&t).unwrap();
            }
        }
    }

    async fn until(&mut self, pred: impl Fn(&Value) -> bool) -> Value {
        loop {
            let m = self.next().await;
            if pred(&m) {
                return m;
            }
        }
    }

    /// Next room snapshot matching `pred`.
    async fn snapshot(&mut self, pred: impl Fn(&Value) -> bool) -> Value {
        self.until(|m| m["type"] == "state_snapshot" && pred(&m["room"]))
            .await["room"]
            .clone()
    }
}

async fn room_with_two(addr: SocketAddr) -> (Client, Client, String) {
    let mut host = Client::login(addr, 1001, "Олег").await;
    let mut guest = Client::login(addr, 2002, "Максим").await;
    host.send(json!({ "type": "create_room", "request_id": "r1" }))
        .await;
    let created = host.until(|m| m["type"] == "room_created").await;
    let room_id = created["room_id"].as_str().unwrap().to_string();
    // Retrying create with the same request id yields the same room.
    host.send(json!({ "type": "create_room", "request_id": "r1" }))
        .await;
    assert_eq!(
        host.until(|m| m["type"] == "room_created").await["room_id"],
        room_id.as_str()
    );

    guest
        .send(json!({ "type": "peek_room", "room_id": room_id }))
        .await;
    let preview = guest.until(|m| m["type"] == "room_preview").await;
    assert_eq!(preview["preview"]["host_name"], "Олег");
    assert_eq!(preview["preview"]["joinable"], true);

    guest
        .send(json!({ "type": "join_room", "room_id": room_id }))
        .await;
    guest.snapshot(|r| r["status"] == "ready").await;
    let seen_by_host = host.snapshot(|r| r["status"] == "ready").await;
    assert_eq!(seen_by_host["opponent"]["name"], "Максим");
    (host, guest, room_id)
}

async fn start_match(host: &mut Client, guest: &mut Client, room_id: &str) -> (Value, Value) {
    host.send(json!({ "type": "set_ready", "room_id": room_id, "ready": true }))
        .await;
    guest
        .send(json!({ "type": "set_ready", "room_id": room_id, "ready": true }))
        .await;
    // Ready twice: must not start a second match.
    guest
        .send(json!({ "type": "set_ready", "room_id": room_id, "ready": true }))
        .await;
    let h = host.snapshot(|r| r["status"] == "playing").await;
    let g = guest.snapshot(|r| r["status"] == "playing").await;
    assert_eq!(h["game"]["match_id"], g["game"]["match_id"]);
    (h, g)
}

fn passive(view: &Value) -> Value {
    if view["legal"]["check"] == true {
        json!({ "type": "check" })
    } else {
        json!({ "type": "call" })
    }
}

#[tokio::test]
async fn rejects_forged_identity_and_foreign_origins() {
    let s = start(":memory:").await;
    let forged = launch(1001).replace("vk_user_id=1001", "vk_user_id=1002");
    let (status, body) = post(
        s.addr,
        "/api/auth",
        &json!({ "launch_params": forged }),
        None,
    )
    .await;
    assert_eq!(
        (status, body["error"]["code"].as_str()),
        (401, Some("bad_launch_params"))
    );
    let (status, _) = post(s.addr, "/api/auth", &json!({ "dev_user_id": 5 }), None).await;
    assert_eq!(status, 401, "dev logins are off");
    let (status, _) = post(s.addr, "/api/ticket", &json!({}), Some("not-a-session")).await;
    assert_eq!(status, 401);

    let (_, body) = post(
        s.addr,
        "/api/auth",
        &json!({ "launch_params": launch(7) }),
        None,
    )
    .await;
    let ticket = body["ticket"].as_str().unwrap();
    assert_eq!(
        open_ws(s.addr, ticket, "https://evil.example").await.err(),
        Some(403)
    );
    assert!(open_ws(s.addr, ticket, ORIGIN).await.is_ok());
    assert_eq!(
        open_ws(s.addr, ticket, ORIGIN).await.err(),
        Some(401),
        "tickets are single-use"
    );
    s.stop();
}

/// Two people play a whole match. Neither ever receives the other's hidden
/// cards; a duplicated action is applied once; a third person can't join.
#[tokio::test]
async fn full_duel_between_two_clients() {
    let s = start(":memory:").await;
    let (mut host, mut guest, room_id) = room_with_two(s.addr).await;

    let mut stranger = Client::login(s.addr, 3003, "Третий").await;
    stranger
        .send(json!({ "type": "join_room", "room_id": room_id }))
        .await;
    let err = stranger.until(|m| m["type"] == "server_error").await;
    assert_eq!(err["code"], "room_full");

    let (mut h, mut g) = start_match(&mut host, &mut guest, &room_id).await;
    let mut duplicate_checked = false;
    let mut hands_checked = 0;
    for _ in 0..600 {
        if h["status"] == "finished" && g["status"] == "finished" {
            break;
        }
        // Hidden cards: during a hand the two holes differ and each client's
        // traffic never names the other's cards.
        let (hv, gv) = (&h["game"]["view"], &g["game"]["view"]);
        if hv["phase"] == "in_hand"
            && gv["phase"] == "in_hand"
            && hv["hand_number"] == gv["hand_number"]
        {
            assert!(hv["opponent_hole"].is_null() && gv["opponent_hole"].is_null());
            // Cards repeat across hands, so look at the current hand only.
            let current = |snap: &Value| {
                let mut s = snap.clone();
                s["game"]["view"]["history"] = json!([]);
                s.to_string()
            };
            let (host_text, guest_text) = (current(&h), current(&g));
            for c in gv["hole"].as_array().unwrap() {
                assert!(!host_text.contains(&c.to_string()), "host saw {c}");
            }
            for c in hv["hole"].as_array().unwrap() {
                assert!(!guest_text.contains(&c.to_string()), "guest saw {c}");
            }
            hands_checked += 1;
        }
        let (me, other, snap) = if h["game"]["clock"]["my_turn"] == true {
            (&mut host, &mut guest, h.clone())
        } else if g["game"]["clock"]["my_turn"] == true {
            (&mut guest, &mut host, g.clone())
        } else {
            // Between hands: wait for the next deal on both sides.
            h = host.snapshot(|_| true).await;
            g = guest.snapshot(|_| true).await;
            continue;
        };
        let game = &snap["game"];
        let action = json!({
            "type": "player_action",
            "room_id": room_id,
            "match_id": game["match_id"],
            "action_id": format!("a{}", game["state_version"]),
            "expected_state_version": game["state_version"],
            "action": passive(&game["view"]),
        });
        me.send(action.clone()).await;
        let ack = me.until(|m| m["type"] == "action_accepted").await;
        assert_eq!(ack["duplicate"], false);
        if !duplicate_checked {
            me.send(action).await; // network retry
            let ack = me
                .until(|m| m["type"] == "action_accepted" || m["type"] == "action_rejected")
                .await;
            assert_eq!(
                (ack["type"].as_str(), ack["duplicate"].as_bool()),
                (Some("action_accepted"), Some(true))
            );
            duplicate_checked = true;
        }
        let _ = other;
        let version = ack["state_version"].as_u64().unwrap();
        let at_least = move |r: &Value| {
            r["game"]["state_version"].as_u64().unwrap_or(0) >= version || r["status"] == "finished"
        };
        h = host.snapshot(at_least).await;
        g = guest.snapshot(at_least).await;
    }
    assert_eq!(h["status"], "finished");
    assert!(hands_checked > 0);
    let (hr, gr) = (&h["game"]["view"]["result"], &g["game"]["view"]["result"]);
    assert_eq!(hr["final_stacks"][0], gr["final_stacks"][1]);
    let total: u64 = hr["final_stacks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_u64().unwrap())
        .sum();
    assert_eq!(total, 1200);
    assert_eq!(
        h["score"]["me"].as_u64().unwrap()
            + h["score"]["opponent"].as_u64().unwrap()
            + h["score"]["draws"].as_u64().unwrap(),
        1
    );

    // Rematch only after both agree.
    host.send(json!({ "type": "request_rematch", "room_id": room_id }))
        .await;
    let offer = guest
        .snapshot(|r| r["rematch"]["requested_by_opponent"] == true)
        .await;
    assert_eq!(offer["status"], "finished");
    guest
        .send(json!({ "type": "accept_rematch", "room_id": room_id }))
        .await;
    let again = guest.snapshot(|r| r["status"] == "playing").await;
    assert_ne!(again["game"]["match_id"], h["game"]["match_id"]);
    for c in [&host, &guest] {
        let (status, p) = get(s.addr, "/api/me/profile?source=server", Some(&c.session)).await;
        assert_eq!(status, 200);
        assert_eq!(p["statistics"]["duel"]["matches_played"], 1);
        assert_eq!(
            p["recent_matches"]["items"][0]["match_id"],
            h["game"]["match_id"]
        );
        assert!(p["recent_matches"]["items"][0].get("hands").is_none());
    }
    s.stop();
}

/// A player drops mid-match and comes back: the opponent sees "reconnecting",
/// and the returning player gets the current state, not a new seat.
#[tokio::test]
async fn reconnect_restores_the_match() {
    let s = start(":memory:").await;
    let (mut host, mut guest, room_id) = room_with_two(s.addr).await;
    let (h, _) = start_match(&mut host, &mut guest, &room_id).await;
    let version = h["game"]["state_version"].clone();

    guest.ws.close(None).await.unwrap();
    let away = host.snapshot(|r| r["opponent"]["connected"] == false).await;
    assert!(away["opponent"]["reconnect_deadline_ms"].as_u64().is_some());

    guest.reconnect().await;
    let back = guest.snapshot(|r| r["status"] == "playing").await;
    assert_eq!(back["game"]["state_version"], version);
    assert_eq!(back["you_are_host"], false);
    host.snapshot(|r| r["opponent"]["connected"] == true).await;

    // The same account opening a second socket replaces the first one.
    let mut second = Client::login(s.addr, 2002, "Максим").await;
    let replaced = guest.until(|m| m["type"] == "server_error").await;
    assert_eq!(replaced["code"], "session_replaced");
    let mine = second.snapshot(|r| r["status"] == "playing").await;
    assert_eq!(
        mine["you_are_host"], false,
        "still the guest seat, not a new player"
    );
    s.stop();
}

#[tokio::test]
async fn stale_and_out_of_turn_actions_are_rejected() {
    let s = start(":memory:").await;
    let (mut host, mut guest, room_id) = room_with_two(s.addr).await;
    let (h, g) = start_match(&mut host, &mut guest, &room_id).await;
    let (waiting, snap) = if h["game"]["clock"]["my_turn"] == true {
        (&mut guest, &g)
    } else {
        (&mut host, &h)
    };
    let game = &snap["game"];
    waiting
        .send(json!({
            "type": "player_action", "room_id": room_id, "match_id": game["match_id"], "action_id": "x1",
            "expected_state_version": game["state_version"], "action": { "type": "call" },
        }))
        .await;
    let r = waiting.until(|m| m["type"] == "action_rejected").await;
    assert_eq!(r["code"], "not_your_turn");
    waiting
        .send(json!({
            "type": "player_action", "room_id": room_id, "match_id": game["match_id"], "action_id": "x2",
            "expected_state_version": 999, "action": { "type": "call" },
        }))
        .await;
    assert_eq!(
        waiting.until(|m| m["type"] == "action_rejected").await["code"],
        "stale_state"
    );
    waiting
        .send(json!({ "type": "surrender", "room_id": room_id }))
        .await;
    let done = waiting.snapshot(|r| r["status"] == "finished").await;
    assert_eq!(done["game"]["view"]["result"]["outcome"], "loss");
    assert_eq!(
        done["game"]["view"]["result"]["forfeit"], "human",
        "the forfeit is mine (I am always 'human')"
    );
    s.stop();
}

/// The server stops mid-match and starts again from its database: the match
/// continues at the same state version and nobody has lost.
#[tokio::test]
async fn match_survives_a_server_restart() {
    let db = std::env::temp_dir().join(format!("pvp-test-{}.sqlite", pvp_server::ids::match_id()));
    let db = db.to_str().unwrap().to_string();
    let s = start(&db).await;
    let (mut host, mut guest, room_id) = room_with_two(s.addr).await;
    let (h, _) = start_match(&mut host, &mut guest, &room_id).await;
    let version = h["game"]["state_version"].clone();
    s.stop();
    drop((host, guest));

    let s = start(&db).await;
    let mut host = Client::login(s.addr, 1001, "Олег").await;
    let mut guest = Client::login(s.addr, 2002, "Максим").await;
    let h = host
        .snapshot(|r| r["status"] == "playing" && r["opponent"]["connected"] == true)
        .await;
    assert_eq!(h["game"]["state_version"], version);
    assert!(h["game"]["view"]["result"].is_null(), "no false result");
    guest
        .send(json!({ "type": "request_snapshot", "room_id": room_id }))
        .await;
    guest.snapshot(|r| r["status"] == "playing").await;
    s.stop();
    for ext in ["", "-wal", "-shm"] {
        let _ = std::fs::remove_file(format!("{db}{ext}"));
    }
}

/// "Играть с другом" again returns the host's open room, so a link already
/// sent keeps working and a friend who joined meanwhile is found there.
#[tokio::test]
async fn new_invite_reuses_the_open_room() {
    let s = start(":memory:").await;
    let mut host = Client::login(s.addr, 1001, "Олег").await;
    let mut ids = vec![];
    for i in 0..5 {
        host.send(json!({ "type": "create_room", "request_id": format!("r{i}") }))
            .await;
        ids.push(
            host.until(|m| m["type"] == "room_created").await["room_id"]
                .as_str()
                .unwrap()
                .to_string(),
        );
    }
    assert!(ids.iter().all(|id| id == &ids[0]), "{ids:?}");
    host.snapshot(|r| r["status"] == "waiting").await;

    let mut guest = Client::login(s.addr, 2002, "Максим").await;
    guest
        .send(json!({ "type": "peek_room", "room_id": ids[0] }))
        .await;
    let preview = guest.until(|m| m["type"] == "room_preview").await;
    assert_eq!(preview["preview"]["joinable"].as_bool(), Some(true));
    guest
        .send(json!({ "type": "join_room", "room_id": ids[0] }))
        .await;
    guest.snapshot(|r| r["status"] == "ready").await;

    host.send(json!({ "type": "create_room", "request_id": "r9" }))
        .await;
    let fresh = host.until(|m| m["type"] == "room_created").await["room_id"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(fresh, ids[0]);
    host.snapshot(|r| r["status"] == "ready").await;
    s.stop();
}

#[tokio::test]
async fn friend_joins_by_room_code() {
    let s = start(":memory:").await;
    let mut host = Client::login(s.addr, 1001, "Олег").await;
    host.send(json!({ "type": "create_room", "request_id": "r1" }))
        .await;
    let created = host.until(|m| m["type"] == "room_created").await;
    assert_eq!(created["reused"], false);
    let room_id = created["room_id"].as_str().unwrap().to_string();
    let lobby = host.snapshot(|r| r["status"] == "waiting").await;
    let code = lobby["code"].as_str().unwrap().to_string();
    assert_eq!(code.len(), 6);

    // "Играть с другом" again: the same room, flagged as still open.
    host.send(json!({ "type": "create_room", "request_id": "r2" }))
        .await;
    let again = host.until(|m| m["type"] == "room_created").await;
    assert_eq!(again["room_id"], room_id.as_str());
    assert_eq!(again["reused"], true);

    let mut guest = Client::login(s.addr, 2002, "Максим").await;
    let spaced = format!("{} {}", &code[..3], &code[3..]);
    guest
        .send(json!({ "type": "find_room", "code": spaced }))
        .await;
    let preview = guest.until(|m| m["type"] == "room_preview").await;
    assert_eq!(preview["preview"]["room_id"], room_id.as_str());
    assert_eq!(preview["preview"]["host_name"], "Олег");
    assert_eq!(preview["preview"]["joinable"], true);
    guest
        .send(json!({ "type": "join_room", "room_id": room_id }))
        .await;
    guest.snapshot(|r| r["status"] == "ready").await;

    // A seated room is no longer found by its code.
    let mut third = Client::login(s.addr, 3003, "Аня").await;
    third
        .send(json!({ "type": "find_room", "code": code }))
        .await;
    let miss = third.until(|m| m["type"] == "server_error").await;
    assert_eq!(miss["code"], "code_not_found");

    // Guessing is capped per user.
    let wrong = if code == "000000" { "000001" } else { "000000" };
    for _ in 0..19 {
        third
            .send(json!({ "type": "find_room", "code": wrong }))
            .await;
        third.until(|m| m["type"] == "server_error").await;
    }
    third
        .send(json!({ "type": "find_room", "code": wrong }))
        .await;
    let capped = third.until(|m| m["type"] == "server_error").await;
    assert_eq!(capped["code"], "too_many_attempts");
    s.stop();
}

/// Without VK a player can join a friend's room by its code, but not host.
#[tokio::test]
async fn guest_joins_by_code_but_cannot_host() {
    let s = start(":memory:").await;
    let key = "g".repeat(43);
    let mut guest = Client::login_guest(s.addr, &key, "Маша").await;
    guest
        .send(json!({ "type": "create_room", "request_id": "g1" }))
        .await;
    let denied = guest.until(|m| m["type"] == "server_error").await;
    assert_eq!(denied["code"], "guest_cannot_host");

    let mut host = Client::login(s.addr, 1001, "Олег").await;
    host.send(json!({ "type": "create_room", "request_id": "r1" }))
        .await;
    let room_id = host.until(|m| m["type"] == "room_created").await["room_id"]
        .as_str()
        .unwrap()
        .to_string();
    let code = host.snapshot(|r| r["status"] == "waiting").await["code"]
        .as_str()
        .unwrap()
        .to_string();

    guest
        .send(json!({ "type": "find_room", "code": code }))
        .await;
    let preview = guest.until(|m| m["type"] == "room_preview").await;
    assert_eq!(preview["preview"]["room_id"], room_id.as_str());
    guest
        .send(json!({ "type": "join_room", "room_id": room_id }))
        .await;
    guest.snapshot(|r| r["status"] == "ready").await;
    let lobby = host.snapshot(|r| r["status"] == "ready").await;
    assert_eq!(lobby["opponent"]["name"], "Маша (гость)");

    // The same browser key later is the same player: the seat is still theirs.
    let mut again = Client::login_guest(s.addr, &key, "Маша").await;
    again
        .send(json!({ "type": "peek_room", "room_id": room_id }))
        .await;
    let back = again.until(|m| m["type"] == "room_preview").await;
    assert_eq!(back["preview"]["already_member"], true);

    let (status, body) = post(s.addr, "/api/auth", &json!({ "guest_key": "short" }), None).await;
    assert_eq!(
        (status, body["error"]["code"].as_str()),
        (400, Some("bad_guest_key"))
    );
    s.stop();
}

/// A fresh guest identity does not reset the wrong-code count: misses are
/// also counted per network. Guest sign-ins are capped per network too.
#[tokio::test]
async fn new_guest_keys_do_not_reset_limits() {
    let s = start(":memory:").await;
    let mut first = Client::login_guest(s.addr, &"a".repeat(43), "А").await;
    for _ in 0..20 {
        first
            .send(json!({ "type": "find_room", "code": "000000" }))
            .await;
        first.until(|m| m["type"] == "server_error").await;
    }
    let mut second = Client::login_guest(s.addr, &"b".repeat(43), "Б").await;
    second
        .send(json!({ "type": "find_room", "code": "000000" }))
        .await;
    let capped = second.until(|m| m["type"] == "server_error").await;
    assert_eq!(capped["code"], "too_many_attempts");

    // Two guests signed in above; eight more fit, the next one does not.
    for i in 0..8 {
        let key = format!("{i}").repeat(43);
        let (status, _) = post(s.addr, "/api/auth", &json!({ "guest_key": key }), None).await;
        assert_eq!(status, 200);
    }
    let (status, body) = post(
        s.addr,
        "/api/auth",
        &json!({ "guest_key": "z".repeat(43) }),
        None,
    )
    .await;
    assert_eq!(
        (status, body["error"]["code"].as_str()),
        (429, Some("busy"))
    );
    s.stop();
}

/// VK and Telegram players share one space: a Telegram player joins a VK
/// host's room by its code and they play. Same numeric ids do not collide.
#[tokio::test]
async fn telegram_player_joins_a_vk_room_by_code() {
    let s = start(":memory:").await;
    let mut host = Client::login(s.addr, 1001, "Олег").await;
    host.send(json!({ "type": "create_room", "request_id": "r1" }))
        .await;
    let room_id = host.until(|m| m["type"] == "room_created").await["room_id"]
        .as_str()
        .unwrap()
        .to_string();
    let code = host.snapshot(|r| r["status"] == "waiting").await["code"]
        .as_str()
        .unwrap()
        .to_string();

    // Same number as the VK host, different platform: a different player.
    let mut tg = Client::login_telegram(s.addr, 1001, "Маша").await;
    tg.send(json!({ "type": "find_room", "code": code })).await;
    let preview = tg.until(|m| m["type"] == "room_preview").await;
    assert_eq!(preview["preview"]["already_member"], false);
    tg.send(json!({ "type": "join_room", "room_id": room_id }))
        .await;
    tg.snapshot(|r| r["status"] == "ready").await;
    let lobby = host.snapshot(|r| r["status"] == "ready").await;
    assert_eq!(lobby["opponent"]["name"], "Маша");

    for c in [&mut host, &mut tg] {
        c.send(json!({ "type": "set_ready", "room_id": room_id, "ready": true }))
            .await;
    }
    tg.snapshot(|r| r["status"] == "playing").await;

    let (status, body) = post(
        s.addr,
        "/api/auth",
        &json!({ "tg_init_data": "user=%7B%22id%22%3A1%7D&auth_date=1&hash=00" }),
        None,
    )
    .await;
    assert_eq!(
        (status, body["error"]["code"].as_str()),
        (401, Some("bad_launch_params"))
    );
    host.send(json!({"type":"surrender","room_id":room_id}))
        .await;
    tg.snapshot(|r| r["status"] == "finished").await;
    let (_, vp) = get(s.addr, "/api/me/profile", Some(&host.session)).await;
    let (_, tp) = get(s.addr, "/api/me/profile", Some(&tg.session)).await;
    assert_ne!(vp["player_id"], tp["player_id"]);
    assert_eq!(vp["platform_badge"], "VK");
    assert_eq!(tp["platform_badge"], "TG");
    assert_eq!(vp["statistics"]["duel"]["losses"], 1);
    assert_eq!(tp["statistics"]["duel"]["wins"], 1);
    assert_eq!(vp["progress"]["xp_total"], 20);
    assert_eq!(tp["progress"]["xp_total"], 30);
    s.stop();
}

// ---------- tables: friends and bots ----------

/// Next table snapshot matching `pred`.
async fn table_snapshot(c: &mut Client, pred: impl Fn(&Value) -> bool) -> Value {
    c.until(|m| m["type"] == "table_snapshot" && pred(&m["table"]))
        .await["table"]
        .clone()
}

/// Plays passively from one seat, starting from snapshot `first`, until the
/// table is finished; returns the final snapshot.
async fn play_table(c: &mut Client, table_id: &str, first: Value) -> Value {
    let mut acted = 0;
    let mut next = Some(first);
    loop {
        let t = match next.take() {
            Some(t) => t,
            None => table_snapshot(c, |_| true).await,
        };
        if t["status"] == "finished" {
            return t;
        }
        let game = &t["game"];
        let version = game["state_version"].as_u64().unwrap();
        if game["clock"]["my_turn"] == true && version > acted {
            acted = version;
            // Two long matches share a socket. Pace this synthetic player below
            // the production limit of 60 messages per 10 s, including lobby commands.
            tokio::time::sleep(Duration::from_millis(200)).await;
            c.send(json!({
                "type": "table_action",
                "table_id": table_id,
                "match_id": game["match_id"],
                "action_id": format!("a{version}"),
                "expected_state_version": version,
                "action": passive(&game["view"]),
            }))
            .await;
        }
    }
}

#[tokio::test]
async fn friends_and_a_bot_play_a_table() {
    let s = start(":memory:").await;
    let mut host = Client::login(s.addr, 1001, "Олег").await;
    let mut friend = Client::login_telegram(s.addr, 777, "Маша").await;
    host.send(json!({ "type": "create_table", "request_id": "t1", "seats": 3 }))
        .await;
    let created = host.until(|m| m["type"] == "table_created").await;
    let table_id = created["table_id"].as_str().unwrap().to_string();
    let lobby = table_snapshot(&mut host, |t| t["status"] == "lobby").await;
    assert_eq!(lobby["seats"].as_array().unwrap().len(), 3);
    assert_eq!(lobby["you_are_host"], true);

    // The friend dictates the code: it finds the table, not a duel room.
    let code = lobby["code"].as_str().unwrap().to_string();
    friend
        .send(json!({ "type": "find_room", "code": code }))
        .await;
    let preview = friend.until(|m| m["type"] == "table_preview").await;
    assert_eq!(preview["preview"]["host_name"], "Олег");
    assert_eq!(preview["preview"]["joinable"], true);
    assert_eq!(preview["preview"]["taken"], 1);
    friend
        .send(json!({ "type": "join_table", "table_id": table_id }))
        .await;
    table_snapshot(&mut friend, |t| t["my_seat"] == 1).await;

    // Only the host seats bots and starts.
    friend
        .send(json!({ "type": "table_add_bot", "table_id": table_id, "opponent": "alex" }))
        .await;
    assert_eq!(
        friend.until(|m| m["type"] == "server_error").await["code"],
        "not_member"
    );
    host.send(json!({ "type": "table_add_bot", "table_id": table_id, "opponent": "alex" }))
        .await;
    table_snapshot(&mut host, |t| t["seats"][2]["type"] == "bot").await;
    host.send(json!({ "type": "start_table", "table_id": table_id }))
        .await;
    let h = table_snapshot(&mut host, |t| t["status"] == "playing").await;
    let f = table_snapshot(&mut friend, |t| t["status"] == "playing").await;
    assert_eq!(h["game"]["match_id"], f["game"]["match_id"]);
    assert_eq!(h["game"]["view"]["hands_total"], 9);
    // Each sees their own cards only.
    assert_ne!(h["game"]["view"]["hole"], f["game"]["view"]["hole"]);

    let table = table_id.clone();
    let (h, f) = tokio::join!(
        play_table(&mut host, &table_id, h),
        play_table(&mut friend, &table, f)
    );
    let first_match = h["game"]["match_id"].clone();
    let places = &h["game"]["view"]["result"]["places"];
    assert_eq!(places, &f["game"]["view"]["result"]["places"]);
    assert_eq!(places.as_array().unwrap().len(), 3);

    // Another match once both agree.
    host.send(json!({ "type": "table_again", "table_id": table_id }))
        .await;
    let waiting = table_snapshot(&mut friend, |t| t["again"]["votes"] == 1).await;
    assert_eq!(waiting["again"]["needed"], 2);
    friend
        .send(json!({ "type": "table_again", "table_id": table_id }))
        .await;
    let again = table_snapshot(&mut host, |t| t["status"] == "playing").await;
    assert_ne!(again["game"]["match_id"], first_match);
    for c in [&host, &friend] {
        let (_, p) = get(s.addr, "/api/me/profile?source=server", Some(&c.session)).await;
        assert_eq!(p["statistics"]["table"]["matches_played"], 1);
        let m = &p["recent_matches"]["items"][0];
        assert_eq!(m["match_id"], first_match);
        assert_eq!(m["human_count"], 2);
        assert_eq!(m["bot_count"], 1);
    }
    s.stop();
}

#[tokio::test]
async fn table_links_peek_and_guests_cannot_host_tables() {
    let s = start(":memory:").await;
    let mut host = Client::login(s.addr, 1001, "Олег").await;
    host.send(json!({ "type": "create_table", "request_id": "t1", "seats": 2 }))
        .await;
    let table_id = host.until(|m| m["type"] == "table_created").await["table_id"]
        .as_str()
        .unwrap()
        .to_string();
    // A duel-style invite link that points at a table.
    let mut guest =
        Client::login_guest(s.addr, "guest-key-0123456789abcdef0123456789", "Гость").await;
    guest
        .send(json!({ "type": "peek_room", "room_id": table_id }))
        .await;
    assert_eq!(
        guest.until(|m| m["type"] == "table_preview").await["preview"]["seats"],
        2
    );
    guest
        .send(json!({ "type": "create_table", "request_id": "g1", "seats": 3 }))
        .await;
    assert_eq!(
        guest.until(|m| m["type"] == "server_error").await["code"],
        "guest_cannot_host"
    );
    guest
        .send(json!({ "type": "join_table", "table_id": table_id }))
        .await;
    table_snapshot(&mut guest, |t| t["my_seat"] == 1).await;
    // Full now.
    let mut late = Client::login(s.addr, 3003, "Поздний").await;
    late.send(json!({ "type": "join_table", "table_id": table_id }))
        .await;
    assert_eq!(
        late.until(|m| m["type"] == "server_error").await["code"],
        "room_full"
    );
    s.stop();
}

#[tokio::test]
async fn a_table_survives_a_server_restart() {
    let dir = std::env::temp_dir().join(format!("blitz-table-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let db = dir.join("t.sqlite3");
    let db = db.to_str().unwrap();
    let _ = std::fs::remove_file(db);
    let s = start(db).await;
    let mut host = Client::login(s.addr, 1001, "Олег").await;
    host.send(json!({ "type": "create_table", "request_id": "t1", "seats": 3 }))
        .await;
    let table_id = host.until(|m| m["type"] == "table_created").await["table_id"]
        .as_str()
        .unwrap()
        .to_string();
    host.send(json!({ "type": "table_add_bot", "table_id": table_id, "opponent": "tight" }))
        .await;
    host.send(json!({ "type": "table_add_bot", "table_id": table_id, "opponent": "novice" }))
        .await;
    host.send(json!({ "type": "start_table", "table_id": table_id }))
        .await;
    let before = table_snapshot(&mut host, |t| t["status"] == "playing").await;
    s.stop();

    let s = start(db).await;
    let mut host = Client::login(s.addr, 1001, "Олег").await;
    let after = table_snapshot(&mut host, |t| t["status"] == "playing").await;
    assert_eq!(after["game"]["match_id"], before["game"]["match_id"]);
    s.stop();
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn personal_progress_is_private_idempotent_and_survives_restart() {
    let db = std::env::temp_dir().join(format!(
        "blitz-profile-{}.sqlite",
        pvp_server::ids::room_id()
    ));
    let db = db.to_str().unwrap();
    let s = start(db).await;
    let (_, a) = post(
        s.addr,
        "/api/auth",
        &json!({"launch_params":launch(42),"name":"А"}),
        None,
    )
    .await;
    let token = a["session"].as_str().unwrap();
    assert_eq!(get(s.addr, "/api/me/profile", None).await.0, 401);
    let (status, empty) = get(s.addr, "/api/me/profile", Some(token)).await;
    assert_eq!(status, 200);
    assert!(empty["statistics"]["all"]["win_rate"].is_null());
    let report = json!({"match_id":"local-0001","mode":"solo","outcome":"win","final_stack":700,"hands_played":8,"hands_won":4,"opponents":["Бот Алекс"]});
    let (status, first) = post(s.addr, "/api/me/local-results", &report, Some(token)).await;
    assert_eq!(status, 200);
    assert_eq!(first["xp"], 0);
    assert_eq!(
        post(s.addr, "/api/me/local-results", &report, Some(token))
            .await
            .1,
        first
    );
    let event = first["event_id"].as_str().unwrap();
    let (_, b) = post(
        s.addr,
        "/api/auth",
        &json!({"launch_params":launch(43)}),
        None,
    )
    .await;
    assert_eq!(
        get(
            s.addr,
            &format!("/api/me/matches/{event}"),
            b["session"].as_str()
        )
        .await
        .0,
        404
    );
    assert_eq!(
        get(s.addr, "/api/me/matches?limit=100000", Some(token))
            .await
            .0,
        400
    );
    assert_eq!(
        get(s.addr, "/api/me/matches?mode=unknown", Some(token))
            .await
            .0,
        400
    );
    let mut invalid = report.clone();
    invalid["player_id"] = json!("someone-else");
    assert_eq!(
        post(s.addr, "/api/me/local-results", &invalid, Some(token))
            .await
            .0,
        422
    );
    let (_, p) = get(s.addr, "/api/me/profile", Some(token)).await;
    assert_eq!(p["statistics"]["all"]["matches_played"], 1);
    assert_eq!(p["progress"]["xp_total"], 0);
    s.stop();
    let s = start(db).await;
    assert_eq!(get(s.addr, "/api/me/profile", Some(token)).await.0, 401);
    let (_, a) = post(
        s.addr,
        "/api/auth",
        &json!({"launch_params":launch(42),"name":"Новое имя"}),
        None,
    )
    .await;
    let (_, p2) = get(s.addr, "/api/me/profile", a["session"].as_str()).await;
    assert_eq!(p2["player_id"], p["player_id"]);
    assert_eq!(p2["display_name"], "Новое имя");
    assert_eq!(p2["progress"]["xp_total"], 0);
    s.stop();
    std::fs::remove_file(db).unwrap();
}

#[tokio::test]
async fn daily_api_uses_verified_owner_and_never_accepts_client_progress() {
    let s = start(":memory:").await;
    let vk = Client::login(s.addr, 73, "VK").await;
    let tg = Client::login_telegram(s.addr, 73, "TG").await;
    assert_eq!(get(s.addr, "/api/me/daily-challenges", None).await.0, 401);
    assert_eq!(
        get(s.addr, "/api/me/daily-challenges", Some("forged"))
            .await
            .0,
        401
    );
    let (a, b) = tokio::join!(
        get(s.addr, "/api/me/daily-challenges", Some(&vk.session)),
        get(
            s.addr,
            "/api/me/daily-challenges?player_id=someone-else&user_id=73",
            Some(&vk.session)
        )
    );
    assert_eq!(a.0, 200);
    assert_eq!(b.0, 200);
    assert_eq!(a.1["items"], b.1["items"]);
    assert_eq!(a.1["total_count"], 3);
    let (_, t) = get(s.addr, "/api/me/daily-challenges", Some(&tg.session)).await;
    assert_ne!(a.1["items"][0]["id"], t["items"][0]["id"]);
    assert_eq!(
        post(
            s.addr,
            "/api/me/daily-challenges",
            &json!({"hand_won":true,"player_id":"someone-else"}),
            Some(&vk.session)
        )
        .await
        .0,
        405
    );
    let report = json!({"match_id":"not-authoritative", "mode":"solo", "outcome":"win", "final_stack":1200, "hands_played":8, "hands_won":8,"opponents":["Бот"]});
    assert_eq!(
        post(s.addr, "/api/me/local-results", &report, Some(&vk.session))
            .await
            .0,
        200
    );
    let (_, after) = get(s.addr, "/api/me/daily-challenges", Some(&vk.session)).await;
    assert_eq!(after["items"], a.1["items"]);
    s.stop();
}

#[tokio::test]
async fn daily_tasks_progress_from_server_bots_without_any_human_opponent() {
    let s = start(":memory:").await;
    let mut host = Client::login(s.addr, 903, "Игрок").await;
    host.send(json!({"type":"create_table","request_id":"daily-bots","seats":2}))
        .await;
    let table_id = host.until(|m| m["type"] == "table_created").await["table_id"]
        .as_str()
        .unwrap()
        .to_string();
    table_snapshot(&mut host, |t| t["status"] == "lobby").await;
    host.send(json!({"type":"table_add_bot","table_id":table_id,"opponent":"alex"}))
        .await;
    table_snapshot(&mut host, |t| t["seats"][1]["type"] == "bot").await;
    host.send(json!({"type":"start_table","table_id":table_id}))
        .await;
    let start = table_snapshot(&mut host, |t| t["status"] == "playing").await;
    let finished = play_table(&mut host, &table_id, start).await;
    let first_wins = finished["game"]["view"]["result"]["hands_won"][0]
        .as_u64()
        .unwrap();
    let (_, one) = get(s.addr, "/api/me/daily-challenges", Some(&host.session)).await;
    assert_eq!(one["items"][0]["progress"], 1);
    let first_hands = finished["game"]["view"]["result"]["hands_played"]
        .as_u64()
        .unwrap();
    assert_eq!(one["items"][1]["progress"], first_hands.min(6));
    assert_eq!(one["items"][2]["progress"], first_wins.min(2));
    host.send(json!({"type":"table_again","table_id":table_id}))
        .await;
    let again = table_snapshot(&mut host, |t| t["status"] == "playing").await;
    let second = play_table(&mut host, &table_id, again).await;
    let second_hands = second["game"]["view"]["result"]["hands_played"]
        .as_u64()
        .unwrap();
    let (_, two) = get(s.addr, "/api/me/daily-challenges", Some(&host.session)).await;
    assert_eq!(
        two["items"][1]["progress"],
        (first_hands + second_hands).min(6)
    );
    assert_eq!(two["items"][0]["progress"], 2);
    assert_eq!(two["items"][0]["status"], "rewarded");
    let (_, p) = get(s.addr, "/api/me/profile", Some(&host.session)).await;
    let match_xp: u64 = p["recent_matches"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["xp"].as_u64().unwrap())
        .sum();
    let daily_xp: u64 = two["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["awarded_xp"].as_u64().unwrap())
        .sum::<u64>()
        + two["completion_bonus"]["awarded_xp"].as_u64().unwrap();
    assert_eq!(p["progress"]["xp_total"], match_xp + daily_xp);
    assert!(match_xp + daily_xp <= 100, "common bot cap");
    s.stop();
}

#[tokio::test]
async fn solo_command_and_daily_rewards_are_idempotent_through_two_restarts() {
    let path = std::env::temp_dir().join(format!(
        "solo-restart-{}.sqlite",
        pvp_server::ids::room_id()
    ));
    let path = path.to_str().unwrap();
    let s = start(path).await;
    let mut host = Client::login(s.addr, 331, "Solo").await;
    let command = json!({"type":"create_solo","request_id":"solo-331-retry","opponent":"tight"});
    host.send(command.clone()).await;
    let created = host.until(|m| m["type"] == "table_created").await;
    let id = created["table_id"].as_str().unwrap().to_string();
    let first = table_snapshot(&mut host, |t| t["status"] == "playing").await;
    let match_id = first["game"]["match_id"].clone();
    assert_eq!(first["seats"].as_array().unwrap().len(), 2);
    assert_eq!(first["seats"][1]["opponent"], "tight");
    host.send(command.clone()).await;
    assert_eq!(
        host.until(|m| m["type"] == "table_created").await["table_id"],
        id
    );
    s.stop();
    let s = start(path).await;
    let mut host = Client::login(s.addr, 331, "Solo").await;
    host.send(command.clone()).await;
    assert_eq!(
        host.until(|m| m["type"] == "table_created").await["table_id"],
        id
    );
    let restored = table_snapshot(&mut host, |t| t["status"] == "playing").await;
    assert_eq!(restored["game"]["match_id"], match_id);
    let finished = play_table(&mut host, &id, restored).await;
    let hands = finished["game"]["view"]["result"]["hands_played"]
        .as_u64()
        .unwrap();
    let (_, daily) = get(s.addr, "/api/me/daily-challenges", Some(&host.session)).await;
    assert_eq!(daily["items"][0]["progress"], 1);
    assert_eq!(daily["items"][1]["progress"], hands.min(6));
    let (_, p) = get(s.addr, "/api/me/profile", Some(&host.session)).await;
    s.stop();
    let s = start(path).await;
    let mut host = Client::login(s.addr, 331, "Solo").await;
    host.send(command).await;
    assert_eq!(
        host.until(|m| m["type"] == "table_created").await["table_id"],
        id
    );
    let terminal = table_snapshot(&mut host, |t| t["status"] == "finished").await;
    assert_eq!(terminal["game"]["match_id"], match_id);
    let (_, again) = get(s.addr, "/api/me/daily-challenges", Some(&host.session)).await;
    assert_eq!(daily["items"], again["items"]);
    assert_eq!(daily["completion_bonus"], again["completion_bonus"]);
    let (_, p2) = get(s.addr, "/api/me/profile", Some(&host.session)).await;
    assert_eq!(p["progress"], p2["progress"]);
    assert_eq!(p2["statistics"]["solo"]["matches_played"], 1);
    let mut guest =
        Client::login_guest(s.addr, "solo-guest-0123456789abcdef0123456789", "Гость").await;
    guest
        .send(json!({"type":"create_solo","request_id":"not-allowed","opponent":"alex"}))
        .await;
    assert_eq!(
        guest.until(|m| m["type"] == "server_error").await["code"],
        "guest_cannot_host"
    );
    s.stop();
    std::fs::remove_file(path).unwrap();
}

#[tokio::test]
async fn daily_analytics_auth_allowlist_and_payload_limits_never_change_xp() {
    let s = start(":memory:").await;
    let host = Client::login_telegram(s.addr, 331, "Игрок").await;
    let event = json!({"event":"daily_challenges_viewed","event_id":"331-test-event"});
    assert_eq!(
        post(s.addr, "/api/me/daily-analytics", &event, None)
            .await
            .0,
        401
    );
    assert_eq!(
        post(
            s.addr,
            "/api/me/daily-analytics",
            &event,
            Some(&host.session)
        )
        .await
        .0,
        200
    );
    assert_eq!(
        post(
            s.addr,
            "/api/me/daily-analytics",
            &event,
            Some(&host.session)
        )
        .await
        .0,
        200
    );
    assert_eq!(
        post(
            s.addr,
            "/api/me/daily-analytics",
            &json!({"event":"xp_awarded","event_id":"331-test-event"}),
            Some(&host.session)
        )
        .await
        .0,
        400
    );
    assert_eq!(
        post(
            s.addr,
            "/api/me/daily-analytics",
            &json!({"event":"daily_challenges_viewed","event_id":"331-test-event","cards":"As"}),
            Some(&host.session)
        )
        .await
        .0,
        422
    );
    assert_eq!(
        post(
            s.addr,
            "/api/me/daily-analytics",
            &json!({"event":"daily_challenges_viewed","event_id":"x".repeat(600)}),
            Some(&host.session)
        )
        .await
        .0,
        413
    );
    let (_, p) = get(s.addr, "/api/me/profile", Some(&host.session)).await;
    assert_eq!(p["progress"]["xp_total"], 0);
    assert_eq!(p["statistics"]["all"]["matches_played"], 0);
    s.stop();
}

#[tokio::test]
async fn training_is_account_scoped_and_stale_device_writes_return_the_latest_revision() {
    let s = start(":memory:").await;
    let path = "/api/me/training";
    let (_, a) = post(
        s.addr,
        "/api/auth",
        &json!({"launch_params":launch(41)}),
        None,
    )
    .await;
    let (_, b) = post(
        s.addr,
        "/api/auth",
        &json!({"launch_params":launch(42)}),
        None,
    )
    .await;
    let token = a["session"].as_str();
    assert_eq!(get(s.addr, path, None).await.0, 401);
    let initial = json!({"revision":0, "progress":null});
    assert_eq!(get(s.addr, path, token).await.1, initial);
    let progress = json!({"v":1, "catalog_version":1, "attempts":{}, "daily":{}, "active_days":[], "current":null});
    let update = json!({"revision":0, "progress":progress});
    let (status, saved) = post(s.addr, path, &update, token).await;
    assert_eq!(status, 200);
    assert_eq!(saved, json!({"revision":1, "progress":progress}));
    let mut stale = update;
    stale["progress"]["active_days"] = json!(["2026-12-01"]);
    assert_eq!(post(s.addr, path, &stale, token).await.1, saved);
    assert_eq!(get(s.addr, path, b["session"].as_str()).await.1, initial);
    stale["revision"] = json!(1);
    assert_eq!(post(s.addr, path, &stale, token).await.1["revision"], 2);
    assert_eq!(
        get(s.addr, path, token).await.1["progress"],
        stale["progress"]
    );
    s.stop();
}
