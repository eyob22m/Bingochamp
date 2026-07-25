package com.bingochamp.gateway.payout

import android.text.Editable
import android.text.TextWatcher
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.AdapterView
import android.widget.ArrayAdapter
import androidx.recyclerview.widget.RecyclerView
import com.bingochamp.gateway.databinding.ItemTelebirrFlowStepBinding

class TelebirrFlowStepsAdapter(
    private val steps: MutableList<TelebirrFlowStep>,
    private val latestScreenLabelsProvider: () -> String,
    private val onChanged: () -> Unit,
) : RecyclerView.Adapter<TelebirrFlowStepsAdapter.Holder>() {

    private val typeLabels = TelebirrStepType.entries.map { it.label }

    inner class Holder(val binding: ItemTelebirrFlowStepBinding) : RecyclerView.ViewHolder(binding.root) {
        private var boundStep: TelebirrFlowStep? = null
        private var suppress = false

        fun bind(step: TelebirrFlowStep, index: Int) {
            boundStep = step
            suppress = true
            binding.stepNumberText.text = "${index + 1}"
            binding.stepEnabledSwitch.isChecked = step.enabled
            binding.stepTitleInput.setText(step.title)
            binding.stepLabelsInput.setText(step.labels)

            val spinner = binding.stepTypeSpinner
            if (spinner.adapter == null) {
                spinner.adapter = ArrayAdapter(
                    binding.root.context,
                    android.R.layout.simple_spinner_dropdown_item,
                    typeLabels,
                )
            }
            spinner.setSelection(TelebirrStepType.entries.indexOf(step.type).coerceAtLeast(0))
            updateLabelsVisibility(step.type)

            binding.moveUpButton.isEnabled = index > 0
            binding.moveDownButton.isEnabled = index < steps.lastIndex

            binding.moveUpButton.setOnClickListener {
                val pos = bindingAdapterPosition
                if (pos > 0) swap(pos, pos - 1)
            }
            binding.moveDownButton.setOnClickListener {
                val pos = bindingAdapterPosition
                if (pos in 0 until steps.lastIndex) swap(pos, pos + 1)
            }
            binding.deleteStepButton.setOnClickListener {
                val pos = bindingAdapterPosition
                if (pos in steps.indices) {
                    steps.removeAt(pos)
                    notifyDataSetChanged()
                    onChanged()
                }
            }
            binding.importActionButton.setOnClickListener {
                val labels = latestScreenLabelsProvider().trim()
                if (labels.isNotBlank()) {
                    step.labels = labels
                    binding.stepLabelsInput.setText(labels)
                    onChanged()
                }
            }
            binding.stepEnabledSwitch.setOnCheckedChangeListener { _, checked ->
                if (!suppress) {
                    step.enabled = checked
                    onChanged()
                }
            }
            spinner.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
                    if (suppress) return
                    step.type = TelebirrStepType.entries[position]
                    updateLabelsVisibility(step.type)
                    onChanged()
                }
                override fun onNothingSelected(parent: AdapterView<*>?) {}
            }

            val titleWatcher = object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                override fun afterTextChanged(s: Editable?) {
                    if (!suppress) {
                        step.title = s?.toString()?.trim().orEmpty().ifBlank { "Step" }
                        onChanged()
                    }
                }
            }
            val labelsWatcher = object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                override fun afterTextChanged(s: Editable?) {
                    if (!suppress) {
                        step.labels = s?.toString()?.trim().orEmpty()
                        onChanged()
                    }
                }
            }
            binding.stepTitleInput.removeTextChangedListener(titleWatcher)
            binding.stepLabelsInput.removeTextChangedListener(labelsWatcher)
            binding.stepTitleInput.addTextChangedListener(titleWatcher)
            binding.stepLabelsInput.addTextChangedListener(labelsWatcher)

            suppress = false
        }

        fun commitToStep() {
            val step = boundStep ?: return
            step.title = binding.stepTitleInput.text?.toString()?.trim().orEmpty().ifBlank { "Step" }
            step.labels = binding.stepLabelsInput.text?.toString()?.trim().orEmpty()
            step.enabled = binding.stepEnabledSwitch.isChecked
            val typeIndex = binding.stepTypeSpinner.selectedItemPosition
            if (typeIndex in TelebirrStepType.entries.indices) {
                step.type = TelebirrStepType.entries[typeIndex]
            }
        }

        private fun updateLabelsVisibility(type: TelebirrStepType) {
            val showActionLabels = type == TelebirrStepType.TAP || type == TelebirrStepType.DETECT_DONE
            binding.stepLabelsLayout.visibility = if (showActionLabels) View.VISIBLE else View.GONE
            binding.importActionButton.visibility = if (type == TelebirrStepType.TAP || type == TelebirrStepType.DETECT_DONE) View.VISIBLE else View.GONE
            if (type == TelebirrStepType.ENTER_PIN) {
                binding.importActionButton.text = "PIN uses saved Settings PIN"
                binding.importActionButton.isEnabled = false
            } else {
                binding.importActionButton.text = "Use current screen for action"
                binding.importActionButton.isEnabled = true
            }
        }

        private fun swap(from: Int, to: Int) {
            val item = steps.removeAt(from)
            steps.add(to, item)
            notifyItemMoved(from, to)
            notifyItemRangeChanged(minOf(from, to), 2)
            onChanged()
        }
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
        val binding = ItemTelebirrFlowStepBinding.inflate(
            LayoutInflater.from(parent.context),
            parent,
            false,
        )
        return Holder(binding)
    }

    override fun onBindViewHolder(holder: Holder, position: Int) {
        holder.bind(steps[position], position)
    }

    override fun getItemCount(): Int = steps.size

    fun commitPendingEdits(recyclerView: androidx.recyclerview.widget.RecyclerView) {
        recyclerView.clearFocus()
        for (i in 0 until itemCount) {
            val holder = recyclerView.findViewHolderForAdapterPosition(i) as? Holder ?: continue
            holder.commitToStep()
        }
    }
}
