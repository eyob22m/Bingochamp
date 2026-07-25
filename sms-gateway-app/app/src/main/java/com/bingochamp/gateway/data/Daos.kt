package com.bingochamp.gateway.data

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query

@Dao
interface DeliveryLogDao {
    @Insert
    suspend fun insert(entry: DeliveryLogEntity): Long

    @Query("SELECT * FROM delivery_logs ORDER BY createdAt DESC LIMIT :limit")
    suspend fun recent(limit: Int): List<DeliveryLogEntity>

    @Query("SELECT COUNT(*) FROM delivery_logs WHERE status = 'sent' AND createdAt >= :since")
    suspend fun countSentSince(since: Long): Int

    @Query("SELECT COUNT(*) FROM delivery_logs WHERE status = 'failed' AND createdAt >= :since")
    suspend fun countFailedSince(since: Long): Int

    @Query("SELECT * FROM delivery_logs WHERE (:status = 'all' OR status = :status) ORDER BY createdAt DESC LIMIT :limit")
    suspend fun recentFiltered(status: String, limit: Int): List<DeliveryLogEntity>

    @Query("DELETE FROM delivery_logs")
    suspend fun clearAll()

    @Query(
        """
        DELETE FROM delivery_logs WHERE id IN (
          SELECT id FROM delivery_logs ORDER BY createdAt DESC LIMIT -1 OFFSET :keep
        )
        """
    )
    suspend fun trim(keep: Int)
}

@Dao
interface PendingPostDao {
    @Insert
    suspend fun insert(entry: PendingPostEntity): Long

    @Query("SELECT * FROM pending_posts WHERE nextRetryAt <= :now ORDER BY createdAt ASC LIMIT :limit")
    suspend fun due(now: Long, limit: Int): List<PendingPostEntity>

    @Query("DELETE FROM pending_posts WHERE id = :id")
    suspend fun delete(id: Long)

    @Query("UPDATE pending_posts SET attempts = :attempts, nextRetryAt = :nextRetryAt WHERE id = :id")
    suspend fun updateRetry(id: Long, attempts: Int, nextRetryAt: Long)

    @Query("SELECT COUNT(*) FROM pending_posts")
    suspend fun count(): Int

    @Query("SELECT COALESCE(MAX(attempts), 0) FROM pending_posts")
    suspend fun maxAttempts(): Int

    @Query("SELECT MIN(nextRetryAt) FROM pending_posts")
    suspend fun nextRetryAt(): Long?

    @Query("SELECT MIN(createdAt) FROM pending_posts")
    suspend fun oldestCreatedAt(): Long?
}

@Dao
interface PostedTxnDao {
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insert(entry: PostedTxnEntity): Long

    @Query("SELECT COUNT(*) FROM posted_txns WHERE txnKey = :txnKey")
    suspend fun exists(txnKey: String): Int
}
