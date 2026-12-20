<script setup lang="ts">
import PlaceCard from './PlaceCard.vue'
import Wordmark from '../resources/ts/design-system/components/Wordmark.vue'
import { Bookmark, ArrowUpRight, ArrowRight, ArrowLeft } from 'lucide-vue-next'
import './theme.css'
</script>

<template>
  <article class="discover">
    <header>
      <Wordmark class="identity" />
      <nav>Discover <span>Journal</span><span><Bookmark :size="17" /> Saved</span></nav>
    </header>
    <div class="cover">
      <small>Northern Italy</small>
      <h1>The Dolomites</h1>
      <div class="actions">
        <span>Explore region <ArrowUpRight :size="17" /></span>
        <ArrowLeft /><ArrowRight />
      </div>
    </div>
    <div class="subhead">Featured escapes <span>View all <ArrowRight :size="16" /></span></div>
    <PlaceCard id="coast" title="Cinque Terre" country="Italy" photo="6" x="36" y="531" width="284" height="230" radius="auto" bookmark="yes" />
    <PlaceCard id="city" title="Kyoto" country="Japan" photo="4" x="338" y="531" width="284" height="230" radius="auto" bookmark="yes" />
    <PlaceCard id="desert" title="Zion" country="United States" photo="7" x="640" y="531" width="284" height="230" radius="auto" bookmark="yes" />
  </article>
</template>

<style scoped>
.discover { position:relative; width:960px; height:818px; padding:0 36px; font:14px -apple-system,Arial,sans-serif; color:var(--ink); background:var(--surface) }
header, nav, span, .actions, .subhead {display:flex; align-items:center; gap:8px}
header {justify-content:space-between; height:82px}
.identity {font-size:26px; --brand-mark:var(--color-violet); --brand-text:var(--ink)}
nav {gap:28px; font-weight:500}
.cover {height:354px; padding:36px; display:flex; flex-direction:column; justify-content:end; border-radius:14px; color:white; background:linear-gradient(0deg,#07170fb5,transparent 83%),url('/photos/0.svg') center 55% / cover}
small {font-size:12px; font-weight:600; text-transform:uppercase; letter-spacing:2px}
h1 {font:normal 68px/1.04 Georgia; letter-spacing:-3px; margin:13px 0 19px}
.actions span {background:white; color:#1c261f; padding:12px 19px; gap:20px; border-radius:40px; margin-right:auto}
.actions > svg {width:38px; height:38px; padding:9px; border-radius:50%; border:1px solid #fff9}
.subhead {font:32px Georgia; letter-spacing:-1px; margin:32px 0 19px; height:44px; justify-content:space-between}
.subhead span {font:14px -apple-system,sans-serif; letter-spacing:0}
</style>
