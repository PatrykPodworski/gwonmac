<script setup lang="ts">
/**
 * An amount of gold written as Guild Wars writes it: platinum with its coin,
 * then the rest in gold with its coin. One platinum is 1,000 gold.
 */
import { computed } from "vue";
import { currencyIcon } from "../../../../src/shared/currency-assets";

const props = defineProps<{ amount: number }>();
const parts = computed(() => ([["platinum", Math.floor(props.amount / 1_000)], ["gold", props.amount % 1_000]] as const)
  .filter(([unit, count]) => unit === "gold" || count > 0)
  .map(([unit, count]) => ({ unit, count: count.toLocaleString("en-US"), icon: currencyIcon(unit) })));
</script>

<template>
  <span class="money-amount"><template v-for="{ unit, count, icon } in parts" :key="unit"><span>{{ count }}</span><img :src="icon" :alt="unit"></template></span>
</template>
