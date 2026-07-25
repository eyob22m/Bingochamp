package com.bingochamp.gateway.ui

import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import com.bingochamp.gateway.databinding.ItemPendingWithdrawalBinding
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class PendingWithdrawalItem(
    val id: String,
    val playerName: String,
    val amount: Double,
    val method: String,
    val receiverNumber: String?,
    val createdAt: Long,
    val status: String = "pending",
    val claimedByDeviceId: String? = null,
)

class WithdrawalsAdapter(
    private val deviceId: String,
    private val onCopyReceiver: (String) -> Unit,
    private val onPay: (PendingWithdrawalItem) -> Unit,
    private val onRelease: (PendingWithdrawalItem) -> Unit,
) : ListAdapter<PendingWithdrawalItem, WithdrawalsAdapter.VH>(DIFF) {
    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
        val binding = ItemPendingWithdrawalBinding.inflate(LayoutInflater.from(parent.context), parent, false)
        return VH(binding, deviceId, onCopyReceiver, onPay, onRelease)
    }

    override fun onBindViewHolder(holder: VH, position: Int) {
        holder.bind(getItem(position))
    }

    class VH(
        private val binding: ItemPendingWithdrawalBinding,
        private val deviceId: String,
        private val onCopyReceiver: (String) -> Unit,
        private val onPay: (PendingWithdrawalItem) -> Unit,
        private val onRelease: (PendingWithdrawalItem) -> Unit,
    ) : RecyclerView.ViewHolder(binding.root) {
        private val timeFmt = SimpleDateFormat("MMM d, HH:mm", Locale.getDefault())

        fun bind(item: PendingWithdrawalItem) {
            binding.withdrawAmount.text = "${item.amount.toInt()} ETB"
            binding.withdrawMethod.text = item.method
            binding.withdrawPlayer.text = item.playerName.ifBlank { "Player" }
            binding.withdrawReceiver.text = item.receiverNumber ?: "—"
            binding.withdrawTime.text = timeFmt.format(Date(item.createdAt))
            binding.withdrawId.text = "#${item.id.takeLast(8).uppercase()}"

            val receiver = item.receiverNumber
            val hasReceiver = !receiver.isNullOrBlank()
            binding.withdrawReceiver.setOnClickListener {
                if (!receiver.isNullOrBlank()) onCopyReceiver(receiver)
            }
            binding.root.setOnLongClickListener {
                if (!receiver.isNullOrBlank()) onCopyReceiver(receiver)
                true
            }

            val claimedByMe = item.status == "paying" && item.claimedByDeviceId == deviceId
            val claimedByOther = item.status == "paying" && item.claimedByDeviceId != null && !claimedByMe

            binding.withdrawStatus.visibility = if (item.status == "paying") View.VISIBLE else View.GONE
            binding.withdrawStatus.text = when {
                claimedByMe -> "Waiting for SMS confirmation"
                claimedByOther -> "In progress on another phone"
                else -> "Paying"
            }

            binding.payButton.visibility = View.VISIBLE
            binding.payButton.text = when {
                claimedByOther -> "Busy on another phone"
                !hasReceiver -> "Receiver missing"
                claimedByMe -> "Withdraw via TeleBirr"
                else -> "Withdraw via TeleBirr"
            }
            binding.payButton.isEnabled = !claimedByOther && hasReceiver
            binding.payButton.setOnClickListener {
                if (!claimedByOther && hasReceiver) onPay(item)
            }

            binding.cancelPayButton.visibility = if (claimedByMe) View.VISIBLE else View.GONE
            binding.cancelPayButton.setOnClickListener { onRelease(item) }
        }
    }

    companion object {
        private val DIFF = object : DiffUtil.ItemCallback<PendingWithdrawalItem>() {
            override fun areItemsTheSame(a: PendingWithdrawalItem, b: PendingWithdrawalItem) = a.id == b.id
            override fun areContentsTheSame(a: PendingWithdrawalItem, b: PendingWithdrawalItem) = a == b
        }
    }
}
