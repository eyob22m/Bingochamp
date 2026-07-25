package com.bingochamp.gateway.ui

import android.graphics.Color
import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.core.content.ContextCompat
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import com.bingochamp.gateway.R
import com.bingochamp.gateway.data.DeliveryLogEntity
import com.bingochamp.gateway.databinding.ItemDeliveryLogBinding
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class LogsAdapter : ListAdapter<DeliveryLogEntity, LogsAdapter.VH>(DIFF) {
    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
        val binding = ItemDeliveryLogBinding.inflate(LayoutInflater.from(parent.context), parent, false)
        return VH(binding)
    }

    override fun onBindViewHolder(holder: VH, position: Int) {
        holder.bind(getItem(position))
    }

    class VH(private val binding: ItemDeliveryLogBinding) : RecyclerView.ViewHolder(binding.root) {
        private val timeFmt = SimpleDateFormat("MMM d, HH:mm:ss", Locale.getDefault())

        fun bind(item: DeliveryLogEntity) {
            binding.logProvider.text = (item.provider ?: "sms").uppercase()
            binding.logTxn.text = buildString {
                append(item.txnId ?: "—")
                item.amountEtb?.let { append(" · ").append(it).append(" ETB") }
            }
            binding.logTime.text = timeFmt.format(Date(item.createdAt))
            binding.logDetail.text = item.detail
            binding.logStatus.text = item.httpCode?.let { "HTTP $it" } ?: item.status.uppercase()

            val (textColor, barColor) = when (item.status) {
                "sent" -> R.color.bc_success to R.color.bc_success
                "queued" -> R.color.bc_accent to R.color.bc_accent
                "ignored", "skipped" -> R.color.bc_muted to R.color.bc_muted
                else -> R.color.bc_error to R.color.bc_error
            }
            binding.logStatus.setTextColor(ContextCompat.getColor(binding.root.context, textColor))
            binding.logStatusBar.setBackgroundColor(ContextCompat.getColor(binding.root.context, barColor))
        }
    }

    companion object {
        private val DIFF = object : DiffUtil.ItemCallback<DeliveryLogEntity>() {
            override fun areItemsTheSame(a: DeliveryLogEntity, b: DeliveryLogEntity) = a.id == b.id
            override fun areContentsTheSame(a: DeliveryLogEntity, b: DeliveryLogEntity) = a == b
        }
    }
}
