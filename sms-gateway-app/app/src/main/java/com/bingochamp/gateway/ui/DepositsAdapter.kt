package com.bingochamp.gateway.ui

import androidx.core.content.ContextCompat
import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import com.bingochamp.gateway.R
import com.bingochamp.gateway.databinding.ItemPendingDepositBinding
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class PendingDepositItem(
    val id: String,
    val playerName: String,
    val playerId: String,
    val amount: Double,
    val method: String,
    val createdAt: Long,
    val verificationStatus: String = "pending",
    val transactionReference: String? = null,
)

class DepositsAdapter(
    private val onCopyReference: (String) -> Unit,
) : ListAdapter<PendingDepositItem, DepositsAdapter.VH>(DIFF) {
    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
        val binding = ItemPendingDepositBinding.inflate(LayoutInflater.from(parent.context), parent, false)
        return VH(binding, onCopyReference)
    }

    override fun onBindViewHolder(holder: VH, position: Int) {
        holder.bind(getItem(position))
    }

    class VH(
        private val binding: ItemPendingDepositBinding,
        private val onCopyReference: (String) -> Unit,
    ) : RecyclerView.ViewHolder(binding.root) {
        private val timeFmt = SimpleDateFormat("MMM d, HH:mm", Locale.getDefault())

        fun bind(item: PendingDepositItem) {
            binding.depositAmount.text = "+${item.amount.toInt()} ETB"
            binding.depositMethod.text = item.method
            binding.depositPlayer.text = item.playerName.ifBlank { item.playerId }
            binding.depositTime.text = timeFmt.format(Date(item.createdAt))
            binding.depositId.text = "#${item.id.takeLast(8).uppercase()}"

            val ref = item.transactionReference?.trim().orEmpty()
            if (ref.isNotBlank()) {
                binding.depositReference.text = "Ref: $ref"
                binding.depositReference.setOnClickListener { onCopyReference(ref) }
            } else {
                binding.depositReference.text = "Awaiting payment SMS"
                binding.depositReference.setOnClickListener(null)
            }

            binding.depositStatus.text = when (item.verificationStatus) {
                "processing" -> "Verifying…"
                "verified" -> "Verified"
                "failed" -> "Failed — check SMS"
                "manual" -> "Manual review"
                else -> "Waiting for SMS"
            }
            val statusColor = when (item.verificationStatus) {
                "processing" -> R.color.bc_primary
                "verified" -> R.color.bc_success
                "failed" -> R.color.bc_error
                "manual" -> R.color.bc_accent
                else -> R.color.bc_accent
            }
            binding.depositStatus.setTextColor(
                ContextCompat.getColor(binding.root.context, statusColor)
            )
        }
    }

    companion object {
        private val DIFF = object : DiffUtil.ItemCallback<PendingDepositItem>() {
            override fun areItemsTheSame(a: PendingDepositItem, b: PendingDepositItem) = a.id == b.id
            override fun areContentsTheSame(a: PendingDepositItem, b: PendingDepositItem) = a == b
        }
    }
}
