package com.bingochamp.gateway.data

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

@Database(
    entities = [DeliveryLogEntity::class, PendingPostEntity::class, PostedTxnEntity::class],
    version = 3,
    exportSchema = false
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun deliveryLogDao(): DeliveryLogDao
    abstract fun pendingPostDao(): PendingPostDao
    abstract fun postedTxnDao(): PostedTxnDao

    companion object {
        @Volatile private var instance: AppDatabase? = null

        private val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS posted_txns (
                        txnKey TEXT NOT NULL PRIMARY KEY,
                        provider TEXT NOT NULL,
                        txnId TEXT NOT NULL,
                        postedAt INTEGER NOT NULL
                    )
                    """.trimIndent()
                )
            }
        }

        private val MIGRATION_2_3 = object : Migration(2, 3) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE pending_posts ADD COLUMN parsedProvider TEXT")
                db.execSQL("ALTER TABLE pending_posts ADD COLUMN parsedTxnId TEXT")
                db.execSQL("ALTER TABLE pending_posts ADD COLUMN parsedAmountEtb REAL")
            }
        }

        fun get(context: Context): AppDatabase {
            return instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    AppDatabase::class.java,
                    "gateway.db"
                )
                    .addMigrations(MIGRATION_1_2, MIGRATION_2_3)
                    .build()
                    .also { instance = it }
            }
        }
    }
}
