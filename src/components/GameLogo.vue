<script setup lang="ts">
// Logo du jeu : lettrage de borne d’arcade posé devant un soleil rayé comme un rideau de garage.
// Taille : hero (accueil), pack (couverture de sachet), bar (en-tête, une seule ligne sans soleil).
// Entrée : le soleil se lève derrière le lettrage, une fois, sauf en mouvement réduit. Sources : pipeline/brand.
import bar from '../assets/ui/logo-bar.svg'
import sun from '../assets/ui/logo-sun.svg'
import words from '../assets/ui/logo-words.svg'

withDefaults(defineProps<{ size?: 'hero' | 'pack' | 'bar'; animate?: boolean }>(), { size: 'hero', animate: true })
</script>

<template>
  <span class="game-logo" :class="[`logo-${size}`, { 'logo-animate': animate }]" aria-label="GarageVerse" role="img">
    <img v-if="size === 'bar'" :src="bar" alt="" draggable="false" />
    <template v-else>
      <img class="logo-sun" :src="sun" alt="" draggable="false" />
      <img class="logo-words" :src="words" alt="" draggable="false" />
    </template>
  </span>
</template>
