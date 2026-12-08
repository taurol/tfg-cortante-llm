use serde_json::{json, Value};
use std::path::Path;

#[cfg(any(target_os = "macos", target_os = "ios"))]
mod apple {
    use std::ffi::{c_char, c_void, CStr, CString};

    extern "C" {
        fn sysctlbyname(nombre: *const c_char, viejo: *mut c_void, largo: *mut usize, nuevo: *mut c_void, nuevo_largo: usize) -> i32;
        fn task_info(tarea: u32, sabor: i32, info: *mut i32, cuenta: *mut u32) -> i32;
        static mach_task_self_: u32;
    }
    #[cfg(target_os = "ios")]
    extern "C" {
        fn os_proc_available_memory() -> usize;
    }
    #[link(name = "objc")]
    extern "C" {
        fn objc_getClass(nombre: *const c_char) -> *mut c_void;
        fn sel_registerName(nombre: *const c_char) -> *mut c_void;
        fn objc_msgSend();
    }
    #[link(name = "Foundation", kind = "framework")]
    extern "C" {}

    fn crudo(nombre: &str) -> Option<Vec<u8>> {
        let n = CString::new(nombre).ok()?;
        let mut largo = 0usize;
        if unsafe { sysctlbyname(n.as_ptr(), std::ptr::null_mut(), &mut largo, std::ptr::null_mut(), 0) } != 0 || largo == 0 {
            return None;
        }
        let mut b = vec![0u8; largo];
        if unsafe { sysctlbyname(n.as_ptr(), b.as_mut_ptr().cast(), &mut largo, std::ptr::null_mut(), 0) } != 0 {
            return None;
        }
        b.truncate(largo);
        Some(b)
    }

    pub fn texto(nombre: &str) -> Option<String> {
        let b = crudo(nombre)?;
        let s = CStr::from_bytes_until_nul(&b).ok()?.to_str().ok()?.trim().to_string();
        (!s.is_empty()).then_some(s)
    }

    pub fn entero(nombre: &str) -> Option<u64> {
        let b = crudo(nombre)?;
        match b.len() {
            4 => Some(u32::from_ne_bytes(b[..4].try_into().ok()?) as u64),
            8 => Some(u64::from_ne_bytes(b[..8].try_into().ok()?)),
            _ => None,
        }
    }

    pub fn disponible(total: Option<u64>) -> Option<u64> {
        #[cfg(target_os = "ios")]
        {
            let d = unsafe { os_proc_available_memory() } as u64;
            if d > 0 {
                return Some(d);
            }
        }
        let nivel = entero("kern.memorystatus_level")?;
        Some(total? / 100 * nivel.min(100))
    }

    pub fn proceso() -> Option<u64> {
        const TASK_VM_INFO: i32 = 22;
        let mut b = [0u64; 64];
        let mut cuenta = (std::mem::size_of_val(&b) / 4) as u32;
        let r = unsafe { task_info(mach_task_self_, TASK_VM_INFO, b.as_mut_ptr().cast(), &mut cuenta) };

        (r == 0 && cuenta as usize * 4 >= 152).then_some(b[18])
    }

    pub fn termico() -> Option<i64> {
        unsafe {
            let clase = objc_getClass(c"NSProcessInfo".as_ptr());
            if clase.is_null() {
                return None;
            }
            let pedir_obj: extern "C" fn(*mut c_void, *mut c_void) -> *mut c_void = std::mem::transmute(objc_msgSend as *const ());
            let pedir_num: extern "C" fn(*mut c_void, *mut c_void) -> isize = std::mem::transmute(objc_msgSend as *const ());
            let info = pedir_obj(clase, sel_registerName(c"processInfo".as_ptr()));
            if info.is_null() {
                return None;
            }
            Some(pedir_num(info, sel_registerName(c"thermalState".as_ptr())) as i64)
        }
    }
}

fn termico_texto(n: i64) -> Option<&'static str> {
    ["nominal", "fair", "serious", "critical"].get(usize::try_from(n).ok()?).copied()
}

fn ocupado(dir: &Path) -> u64 {
    let Ok(l) = std::fs::read_dir(dir) else { return 0 };
    l.flatten()
        .map(|e| match e.file_type() {
            Ok(t) if t.is_dir() => ocupado(&e.path()),
            Ok(t) if t.is_file() => e.metadata().map(|m| m.len()).unwrap_or(0),
            _ => 0,
        })
        .sum()
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
pub fn datos(datos_app: Option<&Path>) -> Value {
    use apple::*;
    let total = entero("hw.memsize");

    let sistema = std::env::var("SIMULATOR_RUNTIME_VERSION").ok().or_else(|| texto("kern.osproductversion")).map(|v| format!("{} {v}", if cfg!(target_os = "ios") { "iOS" } else { "macOS" }));

    let modelo = std::env::var("SIMULATOR_MODEL_IDENTIFIER")
        .ok()
        .or_else(|| if cfg!(target_os = "ios") { texto("hw.machine") } else { texto("hw.model") });
    json!({
        "memoriaTotal": total,
        "memoriaDisponible": disponible(total),
        "memoriaProceso": proceso(),
        "chip": texto("machdep.cpu.brand_string"),
        "modelo": modelo,
        "sistema": sistema,
        "termico": termico().and_then(termico_texto),
        "ocupado": datos_app.map(ocupado),
    })
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
pub fn datos(datos_app: Option<&Path>) -> Value {
    json!({
        "memoriaTotal": null, "memoriaDisponible": null, "memoriaProceso": null, "chip": null,
        "modelo": null, "sistema": null, "termico": null, "ocupado": datos_app.map(ocupado),
    })
}
