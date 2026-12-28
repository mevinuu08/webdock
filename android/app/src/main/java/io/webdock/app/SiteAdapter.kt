package io.webdock.app

import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView

class SiteAdapter(
    private val onOpen: (Site) -> Unit,
    private val onMore: (View, Site) -> Unit,
) : RecyclerView.Adapter<SiteAdapter.Holder>() {

    private var sites: List<Site> = emptyList()

    class Holder(view: View) : RecyclerView.ViewHolder(view) {
        val icon: ImageView = view.findViewById(R.id.icon)
        val name: TextView = view.findViewById(R.id.name)
        val host: TextView = view.findViewById(R.id.host)
        val more: ImageButton = view.findViewById(R.id.more)
    }

    fun submit(list: List<Site>) {
        sites = list
        @Suppress("NotifyDataSetChanged")
        notifyDataSetChanged()
    }

    override fun getItemCount() = sites.size

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder =
        Holder(LayoutInflater.from(parent.context).inflate(R.layout.item_site, parent, false))

    override fun onBindViewHolder(holder: Holder, position: Int) {
        val site = sites[position]
        val ctx = holder.itemView.context
        holder.name.text = site.name
        holder.host.text = site.host
        val icon = Graphics.siteIcon(ctx, site)
        if (icon != null) {
            holder.icon.setPadding(dp(holder, 9), dp(holder, 9), dp(holder, 9), dp(holder, 9))
            holder.icon.setImageBitmap(icon)
        } else {
            holder.icon.setPadding(0, 0, 0, 0)
            holder.icon.setImageBitmap(Graphics.monogram(site, dp(holder, 44)))
        }
        holder.itemView.setOnClickListener { onOpen(site) }
        holder.itemView.contentDescription = "Open ${site.name}"
        holder.more.contentDescription = "More options for ${site.name}"
        holder.more.setOnClickListener { onMore(it, site) }
    }

    private fun dp(holder: Holder, value: Int): Int =
        (value * holder.itemView.resources.displayMetrics.density).toInt()
}
