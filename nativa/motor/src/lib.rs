use std::ffi::{c_char, c_int, c_void, CStr, CString};
use std::sync::atomic::AtomicI32;

#[repr(C)]
struct NmMotor {
    _privado: [u8; 0],
}

type NmTrozo = extern "C" fn(usuario: *mut c_void, datos: *const c_char, largo: usize);

extern "C" {
    fn nm_version() -> *const c_char;
    fn nm_abrir(opciones: *const c_char, error: *mut *mut c_char) -> *mut NmMotor;
    fn nm_pedir(m: *mut NmMotor, ruta: *const c_char, accion: *const c_char, cuerpo: *const c_char,
                trozo: NmTrozo, usuario: *mut c_void, parar: *const AtomicI32) -> c_int;
    fn nm_cerrar(m: *mut NmMotor);
    fn nm_liberar(texto: *mut c_char);
}

pub fn version() -> String {
    unsafe { CStr::from_ptr(nm_version()) }.to_string_lossy().into_owned()
}

pub struct Motor(*mut NmMotor);
unsafe impl Send for Motor {}
unsafe impl Sync for Motor {}

extern "C" fn al_trozo(usuario: *mut c_void, datos: *const c_char, largo: usize) {
    let f = unsafe { &mut *(usuario as *mut &mut dyn FnMut(&[u8])) };
    let bytes = unsafe { std::slice::from_raw_parts(datos as *const u8, largo) };
    f(bytes);
}

impl Motor {

    pub fn abrir(opciones: &serde_json::Value) -> Result<Motor, String> {
        let o = CString::new(opciones.to_string()).map_err(|e| e.to_string())?;
        let mut error: *mut c_char = std::ptr::null_mut();
        let m = unsafe { nm_abrir(o.as_ptr(), &mut error) };
        if m.is_null() {
            let texto = if error.is_null() {
                "llama.cpp no pudo abrir el modelo".to_string()
            } else {
                let t = unsafe { CStr::from_ptr(error) }.to_string_lossy().into_owned();
                unsafe { nm_liberar(error) };
                t
            };
            return Err(texto);
        }
        Ok(Motor(m))
    }

    pub fn pedir(&self, ruta: &str, accion: Option<&str>, cuerpo: &str, parar: &AtomicI32, mut trozo: impl FnMut(&[u8])) -> i32 {
        let ruta = CString::new(ruta).unwrap();
        let accion = accion.map(|a| CString::new(a).unwrap());
        let cuerpo = CString::new(cuerpo).unwrap_or_default();
        let mut f: &mut dyn FnMut(&[u8]) = &mut trozo;
        let usuario = &mut f as *mut &mut dyn FnMut(&[u8]) as *mut c_void;
        unsafe {
            nm_pedir(self.0, ruta.as_ptr(), accion.as_ref().map_or(std::ptr::null(), |a| a.as_ptr()), cuerpo.as_ptr(),
                     al_trozo, usuario, parar as *const AtomicI32)
        }
    }

    pub fn pedir_entero(&self, ruta: &str, accion: Option<&str>, cuerpo: &str) -> (i32, String) {
        let parar = AtomicI32::new(0);
        let mut todo = Vec::new();
        let estado = self.pedir(ruta, accion, cuerpo, &parar, |b| todo.extend_from_slice(b));
        (estado, String::from_utf8_lossy(&todo).into_owned())
    }
}

impl Drop for Motor {
    fn drop(&mut self) {
        unsafe { nm_cerrar(self.0) };
    }
}
