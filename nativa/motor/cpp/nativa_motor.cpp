#include "nativa_motor.h"

#include "common.h"
#include "log.h"
#include "llama.h"
#include "server-context.h"
#include "server-http.h"

#include <atomic>
#include <clocale>
#include <cstring>
#include <functional>
#include <memory>
#include <mutex>
#include <string>
#include <thread>

#ifndef NATIVA_LLAMA_VERSION
#define NATIVA_LLAMA_VERSION "desconocida"
#endif

struct nm_motor {
    common_params params;
    server_context ctx_server;
    std::unique_ptr<server_routes> routes;
    std::thread bucle;
};

static char * copiar(const std::string & s) {
    char * c = static_cast<char *>(malloc(s.size() + 1));
    memcpy(c, s.c_str(), s.size() + 1);
    return c;
}

static ggml_type tipo_cache(const std::string & s) {
    if (s == "f32") return GGML_TYPE_F32;
    if (s == "bf16") return GGML_TYPE_BF16;
    if (s == "q8_0") return GGML_TYPE_Q8_0;
    if (s == "q4_0") return GGML_TYPE_Q4_0;
    if (s == "q5_0") return GGML_TYPE_Q5_0;
    return GGML_TYPE_F16;
}

static std::once_flag inicio;

#if defined(__APPLE__)
#include <TargetConditionals.h>
#if TARGET_OS_SIMULATOR
#include <cstdlib>

__attribute__((constructor)) static void nm_simulador(void) {
    setenv("GGML_METAL_SHARED_BUFFERS_ENABLE", "1", 0);
}
#endif
#endif

extern "C" const char * nm_version(void) { return NATIVA_LLAMA_VERSION; }

extern "C" void nm_liberar(char * texto) { free(texto); }

extern "C" nm_motor * nm_abrir(const char * opciones, char ** error) {
    try {
        std::call_once(inicio, [] {
            std::setlocale(LC_NUMERIC, "C");
            common_init();

            common_log_set_verbosity_thold(getenv("NATIVA_LOG") ? 10 : -1);
            llama_backend_init();
        });
        const json o = json::parse(opciones);
        auto m = std::make_unique<nm_motor>();
        common_params & p = m->params;
        p.model.path = o.at("modelo").get<std::string>();
        p.n_ctx = o.value("n_ctx", 20480);
        p.n_batch = o.value("n_batch", 128);
        p.n_ubatch = o.value("n_ubatch", 128);

        p.n_parallel = o.value("n_parallel", 1);
        p.kv_unified = o.value("kv_unified", true);
        p.swa_full = o.value("swa_full", true);
        p.cache_type_k = tipo_cache(o.value("cache_type_k", std::string("f16")));
        p.cache_type_v = tipo_cache(o.value("cache_type_v", std::string("f16")));
        p.n_gpu_layers = o.value("n_gpu_layers", 999);
        const int hilos = o.value("n_threads", 4);
        p.cpuparams.n_threads = hilos;
        p.cpuparams_batch.n_threads = hilos;
        p.slot_save_path = o.value("carpeta_estados", std::string());
        if (!p.slot_save_path.empty() && p.slot_save_path.back() != '/') p.slot_save_path += '/';

        p.fit_params = false;
        p.warmup = o.value("warmup", true);
        if (o.contains("flash_attn")) {
            p.flash_attn_type = o["flash_attn"].get<bool>() ? LLAMA_FLASH_ATTN_TYPE_AUTO : LLAMA_FLASH_ATTN_TYPE_DISABLED;
        }

        m->routes = std::make_unique<server_routes>(p, m->ctx_server);
        if (!m->ctx_server.load_model(p)) {
            if (error) *error = copiar("llama.cpp no pudo abrir el modelo: el archivo está incompleto o dañado, o no entró en la memoria.");
            return nullptr;
        }
        m->routes->update_meta(m->ctx_server);
        nm_motor * crudo = m.get();
        m->bucle = std::thread([crudo] { crudo->ctx_server.start_loop(); });
        return m.release();
    } catch (const std::exception & e) {
        if (error) *error = copiar(e.what());
        return nullptr;
    }
}

extern "C" int nm_pedir(nm_motor * m, const char * ruta, const char * accion, const char * cuerpo,
                        nm_trozo trozo, void * usuario, const volatile int * parar) {
    const std::function<bool()> detener = [parar] { return parar && *parar != 0; };
    server_http_req req{ {}, {}, "", "", cuerpo ? cuerpo : "", {}, detener };
    server_http_res_ptr res;
    try {
        const std::string r = ruta ? ruta : "";
        if (r == "chat") {
            req.path = "/v1/chat/completions";
            res = m->routes->post_chat_completions(req);
        } else if (r == "slots") {
            req.path = "/slots/0";
            req.params["id_slot"] = "0";
            req.params["action"] = accion ? accion : "";
            res = m->routes->post_slots(req);
        } else {
            const std::string e = R"({"error":{"code":404,"message":"ruta desconocida","type":"not_found_error"}})";
            trozo(usuario, e.data(), e.size());
            return 404;
        }
        if (res->is_stream()) {
            std::string parte;
            bool sigue = true;
            while (sigue) {
                parte.clear();
                sigue = res->next(parte);
                if (!parte.empty()) trozo(usuario, parte.data(), parte.size());
            }
        } else {
            trozo(usuario, res->data.data(), res->data.size());
        }
        const int estado = res->status;
        res->on_complete();
        return estado;
    } catch (const std::exception & e) {
        json err = { { "error", { { "code", 500 }, { "message", e.what() }, { "type", "server_error" } } } };
        const std::string s = err.dump();
        trozo(usuario, s.data(), s.size());
        return 500;
    }
}

extern "C" void nm_cerrar(nm_motor * m) {
    if (!m) return;
    m->ctx_server.terminate();
    if (m->bucle.joinable()) m->bucle.join();
    m->routes.reset();
    delete m;
}
