package com.bingochamp.gateway



import android.app.Notification

import android.app.NotificationChannel

import android.app.NotificationManager

import android.app.PendingIntent

import android.app.Service

import android.content.Context

import android.content.Intent

import android.os.Build

import android.os.IBinder

import androidx.core.app.NotificationCompat

import com.bingochamp.gateway.prefs.GatewayPreferences

import kotlinx.coroutines.CoroutineScope

import kotlinx.coroutines.Dispatchers

import kotlinx.coroutines.Job

import kotlinx.coroutines.SupervisorJob

import kotlinx.coroutines.cancel

import kotlinx.coroutines.delay

import kotlinx.coroutines.isActive

import kotlinx.coroutines.launch



class GatewayForegroundService : Service() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private var watchJob: Job? = null



    override fun onBind(intent: Intent?): IBinder? = null



    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {

        createChannel()

        val notification = buildNotification()

        startForeground(NOTIFICATION_ID, notification)

        startPayoutWatch()

        return START_STICKY

    }



    override fun onDestroy() {

        watchJob?.cancel()

        serviceScope.cancel()

        super.onDestroy()

    }



    private fun startPayoutWatch() {

        watchJob?.cancel()

        watchJob = serviceScope.launch {

            while (isActive) {

                try {

                    GatewayController.runPayoutWatchCycle()

                } catch (_: Exception) {

                    // keep polling

                }

                delay(POLL_INTERVAL_MS)

            }

        }

    }



    private fun buildNotification(): Notification {

        val open = PendingIntent.getActivity(

            this,

            0,

            Intent(this, MainActivity::class.java),

            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

        )

        return NotificationCompat.Builder(this, CHANNEL_ID)

            .setContentTitle(getString(R.string.gateway_notification_title))

            .setContentText(getString(R.string.gateway_notification_text))

            .setSmallIcon(R.drawable.ic_launcher_foreground)

            .setContentIntent(open)

            .setOngoing(true)

            .setCategory(NotificationCompat.CATEGORY_SERVICE)

            .build()

    }



    private fun createChannel() {

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return

        val channel = NotificationChannel(

            CHANNEL_ID,

            getString(R.string.gateway_channel_name),

            NotificationManager.IMPORTANCE_LOW

        ).apply {

            description = getString(R.string.gateway_channel_desc)

        }

        val manager = getSystemService(NotificationManager::class.java)

        manager.createNotificationChannel(channel)

    }



    companion object {

        private const val CHANNEL_ID = "bingo_gateway"

        private const val NOTIFICATION_ID = 1001

        private const val POLL_INTERVAL_MS = 30_000L



        fun start(context: Context) {

            val prefs = GatewayPreferences(context)

            if (!prefs.isGatewayEnabled()) return

            val intent = Intent(context, GatewayForegroundService::class.java)

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {

                context.startForegroundService(intent)

            } else {

                context.startService(intent)

            }

        }



        fun stop(context: Context) {

            context.stopService(Intent(context, GatewayForegroundService::class.java))

        }

    }

}

