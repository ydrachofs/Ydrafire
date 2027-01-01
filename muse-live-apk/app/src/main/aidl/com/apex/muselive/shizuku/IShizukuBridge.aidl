package com.apex.muselive.shizuku;

/** Ponte executada pelo Shizuku com privilegio de shell (sem root). */
interface IShizukuBridge {
    /** Executa um comando de shell e devolve stdout+stderr (limitado). */
    String exec(String command) = 1;
    /** Encerra o processo da ponte. */
    void destroy() = 16777114;
}
