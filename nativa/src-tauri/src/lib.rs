use tauri::{window::Color, WebviewUrl, WebviewWindowBuilder};
#[cfg(any(feature = "pruebas", target_os = "ios"))]
use tauri::Manager;

const FONDO: Color = Color(0x14, 0x18, 0x1a, 0xff);

#[cfg(target_os = "ios")]
fn sin_respaldo(carpeta: &std::path::Path) {
    use objc2::{class, msg_send, runtime::AnyObject};
    let Ok(ruta) = std::ffi::CString::new(carpeta.to_string_lossy().as_bytes()) else { return };
    unsafe {
        let texto: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: ruta.as_ptr()];
        let url: *mut AnyObject = msg_send![class!(NSURL), fileURLWithPath: texto, isDirectory: true];
        let si: *mut AnyObject = msg_send![class!(NSNumber), numberWithBool: true];
        let clave: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: c"NSURLIsExcludedFromBackupKey".as_ptr()];
        if url.is_null() || si.is_null() || clave.is_null() {
            return;
        }
        let _: bool = msg_send![url, setResourceValue: si, forKey: clave, error: std::ptr::null_mut::<*mut AnyObject>()];
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_llama::init())
        .setup(|app| {
            #[cfg(feature = "pruebas")]
            let (url, prueba) = {
                let externa = std::env::var("NATIVA_URL").ok().filter(|u| u.starts_with("http://localhost:") || u.starts_with("http://127.0.0.1:"));
                let url = match &externa {
                    Some(u) => WebviewUrl::External(u.parse().expect("NATIVA_URL no es una dirección")),
                    None => WebviewUrl::App("index.html".into()),
                };
                if let Some(u) = &externa {

                    let origen = u.trim_end_matches('/').to_string();
                    app.add_capability(format!(
                        r#"{{"identifier":"prueba-local","windows":["main"],"remote":{{"urls":["{origen}/*"]}},"permissions":["llama:default","llama:allow-anotar"]}}"#
                    ))?;
                }
                (url, std::env::var("NATIVA_PRUEBA").ok().and_then(|p| std::fs::read_to_string(p).ok()))
            };
            #[cfg(not(feature = "pruebas"))]
            let (url, prueba): (WebviewUrl, Option<String>) = (WebviewUrl::App("index.html".into()), None);
            #[cfg(target_os = "ios")]
            if std::env::var("NATIVA_DATOS").is_err() {
                if let Ok(d) = app.path().app_data_dir() {
                    let modelos = d.join("modelos");
                    if std::fs::create_dir_all(&modelos).is_ok() {
                        sin_respaldo(&modelos);
                    }
                }
            }
            let mut ventana = WebviewWindowBuilder::new(app, "main", url).background_color(FONDO);
            #[cfg(desktop)]
            {
                ventana = ventana.title("Cortante").inner_size(1000.0, 800.0).min_inner_size(360.0, 480.0);
            }
            if let Some(guion) = prueba {
                ventana = ventana.on_page_load(move |w, carga| {
                    if matches!(carga.event(), tauri::webview::PageLoadEvent::Finished) {
                        let _ = w.eval(&guion);
                    }
                });
            }
            let ventana = ventana.build()?;

            #[cfg(target_os = "ios")]
            ventana.with_webview(|w| unsafe {
                use objc2::{msg_send, runtime::AnyObject};
                let vista = w.inner() as *mut AnyObject;
                if let Some(vista) = vista.as_ref() {
                    let desliz: *mut AnyObject = msg_send![vista, scrollView];
                    if let Some(desliz) = desliz.as_ref() {

                        let _: () = msg_send![desliz, setContentInsetAdjustmentBehavior: 2isize];
                    }
                }
            })?;
            #[cfg(not(target_os = "ios"))]
            let _ = ventana;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("no se pudo abrir la aplicación");
}
