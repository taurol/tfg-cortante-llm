#pragma once

#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct nm_motor nm_motor;

typedef void (*nm_trozo)(void * usuario, const char * datos, size_t largo);

const char * nm_version(void);

nm_motor * nm_abrir(const char * opciones, char ** error);

int nm_pedir(nm_motor * m, const char * ruta, const char * accion, const char * cuerpo,
             nm_trozo trozo, void * usuario, const volatile int * parar);

void nm_cerrar(nm_motor * m);

void nm_liberar(char * texto);

#ifdef __cplusplus
}
#endif
