mod dispositivo;
mod huella;

use nativa_motor::Motor;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicI32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tauri::ipc::{Channel, InvokeBody, Request};
use tauri::plugin::{Builder, TauriPlugin};
use tauri::{AppHandle, Manager, Runtime, State};

#[derive(Default)]
struct Estado {
    motor: Mutex<Option<Arc<Motor>>>,
    paradas: Mutex<HashMap<u32, Arc<AtomicI32>>>,
}

const PLACA: &str = if cfg!(any(target_os = "macos", target_os = "ios")) { "Metal" } else { "CPU" };

fn carpeta<R: Runtime>(app: &AppHandle<R>, nombre: &str) -> Result<PathBuf, String> {
    let base = match std::env::var("NATIVA_DATOS") {
        Ok(d) => PathBuf::from(d),
        Err(_) => app.path().app_data_dir().map_err(|e| e.to_string())?,
    };
    let d = base.join(nombre);
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

fn memoria_pico_mb() -> Option<f64> {
    #[cfg(unix)]
    {
        extern "C" {
            fn getrusage(who: i32, uso: *mut [i64; 18]) -> i32;
        }
        let mut uso = [0i64; 18];
        if unsafe { getrusage(0, &mut uso) } != 0 {
            return None;
        }
        let max = uso[4] as f64;
        Some(if cfg!(any(target_os = "macos", target_os = "ios")) { max / 1048576.0 } else { max / 1024.0 })
    }
    #[cfg(not(unix))]
    {
        None
    }
}

fn buscar_modelo<R: Runtime>(app: &AppHandle<R>, nombre: &str, bytes: Option<u64>) -> Result<PathBuf, String> {
    let tamano_ok = |p: &Path| match (bytes, std::fs::metadata(p)) {
        (_, Err(_)) => false,
        (None, Ok(m)) => m.is_file(),

        (Some(b), Ok(m)) => m.is_file() && (m.len() == b || b <= 4),
    };
    if let Ok(fijo) = std::env::var("NATIVA_GGUF") {
        let p = PathBuf::from(fijo);
        if tamano_ok(&p) {
            return Ok(p);
        }
    }
    let dir = carpeta(app, "modelos")?;
    let p = dir.join(Path::new(nombre).file_name().ok_or("nombre de archivo no válido")?);
    if tamano_ok(&p) {
        return Ok(p);
    }

    Err(format!("La aplicación no tiene una copia completa de {nombre}. En Dispositivo, elige el archivo GGUF o descárgalo de nuevo."))
}

#[tauri::command]
fn info() -> Value {
    json!({ "version": nativa_motor::version(), "placa": PLACA, "memoriaPicoMB": memoria_pico_mb() })
}

#[tauri::command]
async fn dispositivo<R: Runtime>(app: AppHandle<R>) -> Value {
    let dir = app.path().app_data_dir().ok();
    tauri::async_runtime::spawn_blocking(move || dispositivo::datos(dir.as_deref())).await.unwrap_or(Value::Null)
}

#[tauri::command]
async fn cargar<R: Runtime>(app: AppHandle<R>, estado: State<'_, Estado>, nombre: String, bytes: Option<u64>, opciones: Value) -> Result<Value, String> {
    let ruta = buscar_modelo(&app, &nombre, bytes)?;
    let estados = carpeta(&app, "estados")?;

    let mut o = json!({ "modelo": ruta, "carpeta_estados": estados });
    for k in ["n_ctx", "n_batch", "n_ubatch", "n_parallel", "kv_unified", "swa_full", "cache_type_k", "cache_type_v", "n_gpu_layers", "n_threads", "flash_attn"] {
        if let Some(v) = opciones.get(k) {
            if !v.is_null() {
                o[k] = v.clone();
            }
        }
    }
    let n_ctx = o.get("n_ctx").and_then(Value::as_i64).unwrap_or(20480);
    let hilos = o.get("n_threads").and_then(Value::as_i64).unwrap_or(4);
    let gpu = o.get("n_gpu_layers").and_then(Value::as_i64) != Some(0);
    estado.motor.lock().unwrap().take();
    let t0 = Instant::now();
    let motor = tauri::async_runtime::spawn_blocking(move || Motor::abrir(&o)).await.map_err(|e| e.to_string())??;
    *estado.motor.lock().unwrap() = Some(Arc::new(motor));
    Ok(json!({ "n_ctx": n_ctx, "n_threads": hilos, "gpu": gpu && PLACA != "CPU", "ms": t0.elapsed().as_millis() as u64,
        "version": nativa_motor::version(), "placa": PLACA, "ruta": ruta, "memoriaPicoMB": memoria_pico_mb() }))
}

#[tauri::command]
fn sacar(estado: State<'_, Estado>) {
    estado.motor.lock().unwrap().take();
}

fn motor(estado: &State<'_, Estado>) -> Result<Arc<Motor>, String> {
    estado.motor.lock().unwrap().clone().ok_or_else(|| "El modelo no está cargado.".to_string())
}

#[tauri::command]
async fn completar(estado: State<'_, Estado>, id: u32, cuerpo: String, canal: Channel<String>) -> Result<i32, String> {
    let m = motor(&estado)?;
    let parar = Arc::new(AtomicI32::new(0));
    estado.paradas.lock().unwrap().insert(id, parar.clone());
    let r = tauri::async_runtime::spawn_blocking(move || {
        m.pedir("chat", None, &cuerpo, &parar, |b| {
            let _ = canal.send(String::from_utf8_lossy(b).into_owned());
        })
    })
    .await
    .map_err(|e| e.to_string());
    estado.paradas.lock().unwrap().remove(&id);
    r
}

#[tauri::command]
fn cancelar(estado: State<'_, Estado>, id: u32) {
    if let Some(p) = estado.paradas.lock().unwrap().get(&id) {
        p.store(1, Ordering::SeqCst);
    }
}

fn ranura(m: Arc<Motor>, accion: &'static str, nombre: String) -> Result<Value, String> {
    let (http, texto) = m.pedir_entero("slots", Some(accion), &json!({ "filename": nombre }).to_string());
    let v: Value = serde_json::from_str(&texto).map_err(|_| texto.clone())?;
    if http != 200 {
        return Err(v["error"]["message"].as_str().unwrap_or(&texto).to_string());
    }
    Ok(v)
}

#[tauri::command]
async fn guardar_estado<R: Runtime>(app: AppHandle<R>, estado: State<'_, Estado>) -> Result<Value, String> {
    let m = motor(&estado)?;
    let dir = carpeta(&app, "estados")?;
    let nombre = format!("lectura-{}.bin", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis());
    let n = nombre.clone();
    let t0 = Instant::now();
    let v = tauri::async_runtime::spawn_blocking(move || ranura(m, "save", n)).await.map_err(|e| e.to_string())??;

    if let Ok(l) = std::fs::read_dir(&dir) {
        let mut viejas: Vec<_> = l.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "bin")).collect();
        viejas.sort();
        let sobran = viejas.len().saturating_sub(4);
        for p in viejas.into_iter().take(sobran) {
            let _ = std::fs::remove_file(p);
        }
    }
    let bytes = std::fs::metadata(dir.join(&nombre)).map(|m| m.len()).unwrap_or(0);
    Ok(json!({ "nombre": nombre, "n_tokens": v["n_saved"], "bytes": bytes, "ms": t0.elapsed().as_millis() as u64 }))
}

#[tauri::command]
async fn recuperar_estado<R: Runtime>(app: AppHandle<R>, estado: State<'_, Estado>, nombre: String) -> Result<Value, String> {
    let m = motor(&estado)?;
    if nombre.contains('/') || nombre.contains('\\') || !carpeta(&app, "estados")?.join(&nombre).is_file() {
        return Err(format!("no está la lectura guardada {nombre}"));
    }
    let t0 = Instant::now();
    let v = tauri::async_runtime::spawn_blocking(move || ranura(m, "restore", nombre)).await.map_err(|e| e.to_string())??;
    Ok(json!({ "n_tokens": v["n_restored"], "ms": t0.elapsed().as_millis() as u64 }))
}

struct Rutas {
    gguf: PathBuf,
    parte: PathBuf,
    ficha: PathBuf,
}

fn rutas<R: Runtime>(app: &AppHandle<R>, id: &str) -> Result<Rutas, String> {

    if id.is_empty() || id.len() > 80 || id.starts_with('.') || !id.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)) {
        return Err(format!("id de modelo no válido: {id}"));
    }
    let d = carpeta(app, "modelos")?;
    Ok(Rutas { gguf: d.join(format!("{id}.gguf")), parte: d.join(format!("{id}.gguf.part")), ficha: d.join(format!("{id}.json")) })
}

fn largo(p: &Path) -> Option<u64> {
    std::fs::metadata(p).ok().filter(|m| m.is_file()).map(|m| m.len())
}

fn leer_ficha(p: &Path) -> Option<Value> {
    serde_json::from_slice(&std::fs::read(p).ok()?).ok()
}

fn escribir_ficha(p: &Path, ficha: &Value) -> Result<(), String> {
    let tmp = p.with_extension("json.tmp");
    std::fs::write(&tmp, ficha.to_string()).map_err(error_de_disco)?;
    std::fs::rename(&tmp, p).map_err(error_de_disco)
}

fn error_de_disco(e: std::io::Error) -> String {

    if e.raw_os_error() == Some(28) {
        "No hay espacio suficiente en el dispositivo. Libera espacio y vuelve a intentarlo.".to_string()
    } else {
        e.to_string()
    }
}

#[tauri::command]
fn pesos_leer<R: Runtime>(app: AppHandle<R>, id: String) -> Result<Value, String> {
    let r = rutas(&app, &id)?;
    Ok(json!({ "ficha": leer_ficha(&r.ficha), "bytes": largo(&r.gguf), "parte": largo(&r.parte) }))
}

#[tauri::command]
fn pesos_empezar<R: Runtime>(app: AppHandle<R>, id: String, ficha: Value, nuevo: bool) -> Result<u64, String> {
    let r = rutas(&app, &id)?;
    if nuevo {
        let _ = std::fs::remove_file(&r.gguf);
        let _ = std::fs::remove_file(&r.parte);
    }
    escribir_ficha(&r.ficha, &ficha)?;
    Ok(largo(&r.parte).unwrap_or(0))
}

#[tauri::command]
async fn pesos_escribir<R: Runtime>(app: AppHandle<R>, request: Request<'_>) -> Result<u64, String> {
    let cab = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(str::to_string);
    let id = cab("nativa-id").ok_or("falta la cabecera nativa-id")?;
    let desde: u64 = cab("nativa-desde").and_then(|v| v.parse().ok()).ok_or("falta la cabecera nativa-desde")?;
    let copia;
    let datos: &[u8] = match request.body() {
        InvokeBody::Raw(b) => b,

        InvokeBody::Json(Value::Array(a)) => {
            copia = a.iter().map(|x| x.as_u64().filter(|n| *n < 256).map(|n| n as u8)).collect::<Option<Vec<u8>>>().ok_or("trozo con datos que no son bytes")?;
            &copia
        }
        _ => return Err("el trozo tiene que llegar como bytes".to_string()),
    };
    let r = rutas(&app, &id)?;
    let mut f = std::fs::OpenOptions::new().create(true).write(true).truncate(false).open(&r.parte).map_err(error_de_disco)?;
    let hay = f.metadata().map_err(|e| e.to_string())?.len();
    if desde == 0 {
        f.set_len(0).map_err(error_de_disco)?;
    } else if hay != desde {
        return Err(format!("La copia tiene {hay} bytes y el trozo empieza en {desde}. Vuelve a intentarlo."));
    }
    f.seek(SeekFrom::Start(desde)).map_err(|e| e.to_string())?;
    f.write_all(datos).map_err(error_de_disco)?;
    Ok(desde + datos.len() as u64)
}

#[tauri::command]
async fn pesos_terminar<R: Runtime>(app: AppHandle<R>, id: String, total: u64, sha256: Option<String>, canal: Channel<u64>) -> Result<Value, String> {
    let r = rutas(&app, &id)?;
    let mut ficha = leer_ficha(&r.ficha).ok_or("No hay ninguna copia en curso de este modelo.")?;
    tauri::async_runtime::spawn_blocking(move || {
        let hay = largo(&r.parte).unwrap_or(0);
        if hay != total {
            return Err(format!("La copia quedó incompleta: {hay} de {total} bytes."));
        }
        let mut f = std::fs::File::open(&r.parte).map_err(|e| e.to_string())?;
        let mut b = vec![0u8; 8 << 20];
        let mut cabeza = [0u8; 4];
        if f.read_exact(&mut cabeza).is_err() || &cabeza != b"GGUF" {
            let _ = std::fs::remove_file(&r.parte);
            return Err("El archivo no es GGUF.".to_string());
        }
        f.seek(SeekFrom::Start(0)).map_err(|e| e.to_string())?;
        let mut h = huella::Sha256::new();
        let (mut leidos, mut avisado) = (0u64, 0u64);
        loop {
            let n = f.read(&mut b).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            h.sumar(&b[..n]);
            leidos += n as u64;
            if leidos - avisado >= 64 << 20 || leidos == total {
                avisado = leidos;
                let _ = canal.send(leidos);
            }
        }
        let hallada = h.hex();
        if let Some(s) = sha256.as_deref().filter(|s| !s.is_empty()) {
            if !s.eq_ignore_ascii_case(&hallada) {
                let _ = std::fs::remove_file(&r.parte);
                return Err("El archivo no coincide con el publicado (SHA-256). Se borró: descárgalo de nuevo.".to_string());
            }
            ficha["sha256"] = json!(s.to_ascii_lowercase());
        }
        std::fs::rename(&r.parte, &r.gguf).map_err(|e| e.to_string())?;
        ficha["estado"] = json!("listo");
        ficha["total"] = json!(total);
        ficha["huella"] = json!(hallada);
        escribir_ficha(&r.ficha, &ficha)?;
        Ok(json!({ "bytes": total, "huella": hallada }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn pesos_borrar<R: Runtime>(app: AppHandle<R>, id: String) -> Result<(), String> {
    let r = rutas(&app, &id)?;
    for p in [&r.gguf, &r.parte, &r.ficha] {
        if let Err(e) = std::fs::remove_file(p) {
            if e.kind() != std::io::ErrorKind::NotFound {
                return Err(e.to_string());
            }
        }
    }
    Ok(())
}

#[cfg(feature = "pruebas")]
#[tauri::command]
fn anotar(linea: String) -> Result<(), String> {
    let Ok(ruta) = std::env::var("NATIVA_SALIDA") else { return Ok(()) };
    let mut f = std::fs::OpenOptions::new().create(true).append(true).open(ruta).map_err(|e| e.to_string())?;
    writeln!(f, "{linea}").map_err(|e| e.to_string())
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    let guion = include_str!("motor-tauri.js")
        .replace("__VERSION__", &nativa_motor::version())
        .replace("__PLACA__", PLACA);
    let b = Builder::new("llama").js_init_script(guion);
    #[cfg(feature = "pruebas")]
    let b = b.invoke_handler(tauri::generate_handler![
        info, dispositivo, cargar, sacar, completar, cancelar, guardar_estado, recuperar_estado, anotar,
        pesos_leer, pesos_empezar, pesos_escribir, pesos_terminar, pesos_borrar
    ]);
    #[cfg(not(feature = "pruebas"))]
    let b = b.invoke_handler(tauri::generate_handler![
        info, dispositivo, cargar, sacar, completar, cancelar, guardar_estado, recuperar_estado,
        pesos_leer, pesos_empezar, pesos_escribir, pesos_terminar, pesos_borrar
    ]);
    b.setup(|app, _| {
            app.manage(Estado::default());
            Ok(())
        })
        .build()
}
