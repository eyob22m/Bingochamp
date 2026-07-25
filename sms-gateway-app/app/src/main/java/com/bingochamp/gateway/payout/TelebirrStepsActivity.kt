package com.bingochamp.gateway.payout

import android.os.Bundle
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.recyclerview.widget.LinearLayoutManager
import com.bingochamp.gateway.databinding.ActivityTelebirrStepsBinding
import com.bingochamp.gateway.prefs.GatewayPreferences

class TelebirrStepsActivity : AppCompatActivity() {
    private lateinit var binding: ActivityTelebirrStepsBinding
    private val steps = mutableListOf<TelebirrFlowStep>()
    private lateinit var adapter: TelebirrFlowStepsAdapter

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityTelebirrStepsBinding.inflate(layoutInflater)
        setContentView(binding.root)

        setSupportActionBar(binding.stepsToolbar)
        supportActionBar?.setDisplayHomeAsUpEnabled(true)
        binding.stepsToolbar.setNavigationOnClickListener { finish() }

        steps.addAll(TelebirrFlowStore.load(this))
        adapter = TelebirrFlowStepsAdapter(
            steps,
            latestScreenLabelsProvider = { GatewayPreferences(this).getTelebirrLastScreenLabels() },
        ) { /* edits kept in list */ }
        binding.stepsRecycler.layoutManager = LinearLayoutManager(this)
        binding.stepsRecycler.adapter = adapter

        binding.saveStepsButton.setOnClickListener {
            binding.stepsRecycler.clearFocus()
            adapter.commitPendingEdits(binding.stepsRecycler)
            TelebirrFlowStore.save(this, steps)
            Toast.makeText(this, "TeleBirr steps saved (${steps.count { it.enabled }} active)", Toast.LENGTH_SHORT).show()
            finish()
        }
        binding.resetStepsButton.setOnClickListener {
            steps.clear()
            steps.addAll(TelebirrFlowStore.resetDefaults(this))
            adapter.notifyDataSetChanged()
            Toast.makeText(this, "Restored default steps", Toast.LENGTH_SHORT).show()
        }
        binding.addStepButton.setOnClickListener {
            val nextId = (steps.maxOfOrNull { it.id } ?: 0) + 1
            steps.add(TelebirrFlowStep(nextId, "New step", TelebirrStepType.TAP, "ok"))
            adapter.notifyItemInserted(steps.lastIndex)
        }
    }
}
