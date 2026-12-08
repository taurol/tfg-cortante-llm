use nativa_motor::Motor;
use serde_json::{json, Value};
use std::io::{BufRead, Write};
use std::sync::atomic::AtomicI32;
use std::time::Instant;

fn escribir(v: Value) {
    let mut o = std::io::stdout().lock();
    let _ = writeln!(o, "{v}");
    let _ = o.flush();
}

fn main() {
    let mut motor: Option<Motor> = None;
    for linea in std::io::stdin().lock().lines() {
        let Ok(linea) = linea else { break };
        let Ok(m) = serde_json::from_str::<Value>(&linea) else { continue };
        match m["op"].as_str().unwrap_or("") {
            "abrir" => {
                motor = None;
                let t0 = Instant::now();
                match Motor::abrir(&m["opciones"]) {
                    Ok(x) => {
                        motor = Some(x);
                        escribir(json!({"abierto": true, "ms": t0.elapsed().as_millis() as u64, "version": nativa_motor::version()}));
                    }
                    Err(e) => escribir(json!({"abierto": false, "error": e})),
                }
            }
            "pedir" => {
                let id = m["id"].clone();
                let Some(x) = motor.as_ref() else {
                    escribir(json!({"id": id, "fin": 503}));
                    continue;
                };
                let parar = AtomicI32::new(0);
                let estado = x.pedir(m["ruta"].as_str().unwrap_or("chat"), m["accion"].as_str(), m["cuerpo"].as_str().unwrap_or("{}"), &parar,
                    |b| escribir(json!({"id": id, "trozo": String::from_utf8_lossy(b)})));
                escribir(json!({"id": id, "fin": estado}));
            }
            "cerrar" => {
                motor = None;
                escribir(json!({"cerrado": true}));
            }
            _ => {}
        }
    }
}
