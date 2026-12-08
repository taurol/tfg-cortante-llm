cmake_minimum_required(VERSION 3.14)
project(nativa_motor C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

set(LLAMA_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../vendor/llama.cpp" CACHE PATH "fuentes de llama.cpp")

set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_COMMON ON CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TOOLS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_APP OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_UI OFF CACHE BOOL "" FORCE)
set(LLAMA_OPENSSL OFF CACHE BOOL "" FORCE)
set(LLAMA_TOOLS_INSTALL OFF CACHE BOOL "" FORCE)
set(MTMD_VIDEO OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
if (APPLE)
    set(GGML_METAL_EMBED_LIBRARY ON CACHE BOOL "" FORCE)
endif()

add_subdirectory(${LLAMA_DIR} llama.cpp)
add_subdirectory(${LLAMA_DIR}/tools/mtmd mtmd)

set(SERVER_DIR ${LLAMA_DIR}/tools/server)
add_library(nativa_motor STATIC
    nativa_motor.cpp
    ${SERVER_DIR}/server-context.cpp
    ${SERVER_DIR}/server-task.cpp
    ${SERVER_DIR}/server-chat.cpp
    ${SERVER_DIR}/server-common.cpp
    ${SERVER_DIR}/server-decision.cpp
    ${SERVER_DIR}/server-schema.cpp
    ${SERVER_DIR}/server-slot-sched.cpp
    ${SERVER_DIR}/server-stream.cpp
    ${SERVER_DIR}/server-queue.cpp
    ${SERVER_DIR}/server-realtime.cpp
)
target_include_directories(nativa_motor PRIVATE ${SERVER_DIR} ${LLAMA_DIR}/tools/mtmd ${LLAMA_DIR} ${LLAMA_DIR}/vendor ${CMAKE_CURRENT_SOURCE_DIR})
target_link_libraries(nativa_motor PUBLIC llama-common mtmd llama ggml vendor::hash cpp-httplib)

execute_process(COMMAND git rev-list --count HEAD WORKING_DIRECTORY ${LLAMA_DIR}
    OUTPUT_VARIABLE NUMERO OUTPUT_STRIP_TRAILING_WHITESPACE ERROR_QUIET)
execute_process(COMMAND git rev-parse --short=7 HEAD WORKING_DIRECTORY ${LLAMA_DIR}
    OUTPUT_VARIABLE COMMIT OUTPUT_STRIP_TRAILING_WHITESPACE ERROR_QUIET)
if (NOT NUMERO OR NUMERO LESS 100)
    execute_process(COMMAND git describe --tags --exact-match WORKING_DIRECTORY ${LLAMA_DIR}
        OUTPUT_VARIABLE ETIQUETA OUTPUT_STRIP_TRAILING_WHITESPACE ERROR_QUIET)
    set(VERSION_LLAMA "${ETIQUETA}-${COMMIT}")
else()
    set(VERSION_LLAMA "b${NUMERO}-${COMMIT}")
endif()
target_compile_definitions(nativa_motor PRIVATE NATIVA_LLAMA_VERSION="${VERSION_LLAMA}")

install(TARGETS nativa_motor ARCHIVE DESTINATION lib)
