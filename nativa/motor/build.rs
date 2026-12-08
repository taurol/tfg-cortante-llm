use std::path::{Path, PathBuf};

fn bibliotecas(dir: &Path, salida: &mut Vec<PathBuf>) {
    if let Ok(l) = std::fs::read_dir(dir) {
        for e in l.flatten() {
            let p = e.path();
            if p.is_dir() {
                bibliotecas(&p, salida);
            } else if p.extension().is_some_and(|x| x == "a" || x == "lib") {
                salida.push(p);
            }
        }
    }
}

fn main() {
    println!("cargo:rerun-if-env-changed=NATIVA_SOLO_REVISAR");

    if std::env::var("NATIVA_SOLO_REVISAR").is_ok() {
        return;
    }
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap();
    let arch = std::env::var("CARGO_CFG_TARGET_ARCH").unwrap();
    let target = std::env::var("TARGET").unwrap();
    let mut c = cmake::Config::new("cpp");
    c.profile("Release")
        .define("GGML_NATIVE", "OFF")
        .define("LLAMA_BUILD_NUMBER", "12637")
        .build_target("nativa_motor");
    if let Ok(j) = std::env::var("NATIVA_JOBS") {
        c.build_arg(format!("-j{j}"));
    } else {
        c.build_arg("-j4");
    }
    match os.as_str() {
        "macos" => {
            c.define("GGML_METAL", "ON").define("CMAKE_OSX_DEPLOYMENT_TARGET", "13.3");
            if arch == "aarch64" {
                c.define("CMAKE_OSX_ARCHITECTURES", "arm64");
            }
        }
        "ios" => {
            let sim = target.ends_with("-sim") || arch == "x86_64";
            c.define("CMAKE_SYSTEM_NAME", "iOS")
                .define("CMAKE_OSX_ARCHITECTURES", if arch == "aarch64" { "arm64" } else { "x86_64" })
                .define("CMAKE_OSX_SYSROOT", if sim { "iphonesimulator" } else { "iphoneos" })
                .define("CMAKE_OSX_DEPLOYMENT_TARGET", "16.4")
                .define("GGML_METAL", "ON")

                .define("GGML_BLAS", "OFF")
                .define("GGML_ACCELERATE", "OFF")
                .define("LLAMA_SUBPROCESS", "OFF");
        }
        "android" => {

            if let Ok(ndk) = std::env::var("ANDROID_NDK_HOME").or_else(|_| std::env::var("NDK_HOME")) {
                c.define("CMAKE_TOOLCHAIN_FILE", format!("{ndk}/build/cmake/android.toolchain.cmake"));
            }
            let abi = match arch.as_str() { "aarch64" => "arm64-v8a", "arm" => "armeabi-v7a", "x86_64" => "x86_64", _ => "x86" };
            c.define("ANDROID_ABI", abi)
                .define("ANDROID_PLATFORM", "android-28")
                .define("GGML_OPENMP", "OFF")
                .define("LLAMA_SUBPROCESS", "OFF");
            if arch == "aarch64" {
                c.define("GGML_CPU_ARM_ARCH", "armv8.2-a+dotprod+i8mm");
            }
        }
        "windows" => {

            if std::env::var("VULKAN_SDK").is_ok() {
                c.define("GGML_VULKAN", "ON");
            }

            c.static_crt(true)
                .define("CMAKE_POLICY_DEFAULT_CMP0091", "NEW")
                .define("CMAKE_MSVC_RUNTIME_LIBRARY", "MultiThreaded");

            if arch == "x86_64" {
                c.define("GGML_AVX2", "ON").define("GGML_FMA", "ON").define("GGML_F16C", "ON");
            }
        }
        _ => {}
    }
    let salida = c.build();
    let mut libs = Vec::new();
    bibliotecas(&salida.join("build"), &mut libs);
    let mut dirs: Vec<PathBuf> = libs.iter().filter_map(|p| p.parent().map(Path::to_path_buf)).collect();
    dirs.sort();
    dirs.dedup();
    for d in &dirs {
        println!("cargo:rustc-link-search=native={}", d.display());
    }

    let orden = ["nativa_motor", "mtmd", "llama-common", "llama-common-base", "cpp-httplib", "vendor-hash", "llama",
        "ggml", "ggml-cpu", "ggml-blas", "ggml-metal", "ggml-vulkan", "ggml-base"];
    let nombre = |p: &PathBuf| {
        let s = p.file_stem().unwrap().to_string_lossy().to_string();
        s.strip_prefix("lib").map(str::to_string).unwrap_or(s)
    };
    let presentes: Vec<String> = libs.iter().map(nombre).collect();
    for n in orden {

        if os == "ios" && n == "ggml-blas" {
            continue;
        }
        if presentes.iter().any(|p| p == n) {
            println!("cargo:rustc-link-lib=static={n}");
        }
    }
    for p in &presentes {
        if !orden.contains(&p.as_str()) {
            println!("cargo:warning=biblioteca sin enlazar: {p}");
        }
    }
    match os.as_str() {
        "macos" | "ios" => {
            let marcos: &[&str] = if os == "ios" { &["Foundation", "Metal", "MetalKit"] } else { &["Foundation", "Metal", "MetalKit", "Accelerate"] };
            for f in marcos {
                println!("cargo:rustc-link-lib=framework={f}");
            }
            println!("cargo:rustc-link-lib=c++");

            if os == "macos" {
                if let Ok(o) = std::process::Command::new("xcrun").args(["--sdk", "macosx", "clang", "-print-libgcc-file-name"]).output() {
                    let rt = PathBuf::from(String::from_utf8_lossy(&o.stdout).trim());
                    if rt.is_file() {
                        println!("cargo:rustc-link-search=native={}", rt.parent().unwrap().display());
                        println!("cargo:rustc-link-lib=static=clang_rt.osx");
                    }
                }
            }
        }
        "android" => {
            println!("cargo:rustc-link-lib=c++_shared");
            println!("cargo:rustc-link-lib=log");
        }
        "linux" => println!("cargo:rustc-link-lib=stdc++"),
        _ => {}
    }
    println!("cargo:rerun-if-changed=cpp");
    println!("cargo:rerun-if-env-changed=NATIVA_JOBS");
}
