package com.apex.muselive.core

import android.app.Application

class MuseApp : Application() {
    lateinit var prefs: Prefs
        private set

    override fun onCreate() {
        super.onCreate()
        prefs = Prefs(this)
        AppLog.init(this)
    }

    companion object {
        fun of(context: android.content.Context): MuseApp =
            context.applicationContext as MuseApp
    }
}
