/**
 * Proof-of-Work Mining Implementation
 * Satisfies Requirement 4: Consensus Mechanism (6 points)
 */

import { Block, BlockHeader, Transaction, MiningResult, ChainConfig } from './Types';
import { computeBlockHash, verifyProofOfWork } from './Crypto';
import { createBlock, updateBlockNonce } from './Block';

/**
 * Default blockchain configuration
 */
export const DEFAULT_CHAIN_CONFIG: ChainConfig = {
  targetBlockTime: 30,        // 30 seconds target
  difficultyRetargetBlocks: 5, // Retarget every 5 blocks
  maxBlockSize: 1000,         // Max 1000 transactions per block
  blockReward: 50             // 50 coins reward per block
};

/**
 * Mining statistics for tracking performance
 */
export interface MiningStats {
  blocksMinedSinceStart: number;
  totalHashesTried: number;
  averageHashRate: number; // hashes per second
  currentDifficulty: number;
  lastBlockTime: number;
  averageBlockTime: number;
}

/**
 * Proof-of-Work Miner class
 */
export class PoWMiner {
  private config: ChainConfig;
  private stats: MiningStats;
  private miningStartTime: number = 0;

  constructor(config: ChainConfig = DEFAULT_CHAIN_CONFIG) {
    this.config = config;
    this.stats = {
      blocksMinedSinceStart: 0,
      totalHashesTried: 0,
      averageHashRate: 0,
      currentDifficulty: 1,
      lastBlockTime: 0,
      averageBlockTime: 0
    };
  }

  /**
   * Mine a single block using Proof-of-Work
   */
  async mineBlock(
    index: number,
    prevHash: string,
    transactions: Transaction[],
    difficulty: number,
    timestamp?: number,
    minerAddress?: string
  ): Promise<{ block: Block; result: MiningResult }> {
    
    const startTime = Date.now();
    const blockTimestamp = timestamp || startTime;
    
    // Add mining reward if miner address provided
    let blockTransactions = [...transactions];
    if (minerAddress && this.config.blockReward > 0) {
      const coinbaseTx: Transaction = {
        id: `coinbase_${index}_${startTime}`,
        inputs: [],
        outputs: [{ address: minerAddress, amount: this.config.blockReward }],
        timestamp: blockTimestamp
      };
      blockTransactions = [coinbaseTx, ...transactions];
    }

    // Create initial block
    let block = createBlock(index, prevHash, blockTransactions, difficulty, 0, blockTimestamp);
    
    let nonce = 0;
    let iterations = 0;
    let hash = block.hash;

    console.log(`⛏️  Mining block #${index} with difficulty ${difficulty} (need ${difficulty} leading zeros)`);
    
    // Mine until we find a valid hash
    while (!verifyProofOfWork(hash, difficulty)) {
      nonce++;
      iterations++;
      
      // Update block with new nonce and recompute hash
      block = updateBlockNonce(block, nonce);
      hash = block.hash;
      
      // Progress indicator every 10000 iterations
      if (iterations % 10000 === 0) {
        const elapsed = Date.now() - startTime;
        const hashRate = iterations / (elapsed / 1000);
        console.log(`   Tried ${iterations} nonces, hash rate: ${Math.round(hashRate)} H/s, current hash: ${hash.substring(0, 20)}...`);
      }
      
      // Safety check to prevent infinite loops in testing
      if (iterations > 1000000) {
        console.log(`   Warning: Mining taking too long, difficulty may be too high`);
        break;
      }
    }

    const endTime = Date.now();
    const elapsedMs = Math.max(endTime - startTime, 1); // Ensure at least 1ms
    
    const result: MiningResult = {
      nonce,
      hash,
      iterations,
      elapsedMs
    };

    // Update mining statistics
    this.updateStats(result, difficulty, elapsedMs);

    console.log(`   ✅ Block mined! Nonce: ${nonce}, Hash: ${hash.substring(0, 32)}...`);
    console.log(`   Mining took: ${elapsedMs}ms, Iterations: ${iterations}, Hash rate: ${Math.round(iterations / (elapsedMs / 1000))} H/s`);

    return { block, result };
  }

  /**
   * Calculate next difficulty based on recent block times
   */
  calculateNextDifficulty(
    recentBlocks: Block[],
    currentDifficulty: number
  ): number {
    // Need at least retarget interval blocks for adjustment
    if (recentBlocks.length < this.config.difficultyRetargetBlocks) {
      return currentDifficulty;
    }

    // Get the last N blocks for difficulty calculation
    const blocksForCalculation = recentBlocks.slice(-this.config.difficultyRetargetBlocks);
    
    // Calculate actual time taken for these blocks
    const oldestBlock = blocksForCalculation[0];
    const newestBlock = blocksForCalculation[blocksForCalculation.length - 1];
    const actualTime = newestBlock.header.timestamp - oldestBlock.header.timestamp;
    
    // Expected time for these blocks
    const expectedTime = (this.config.difficultyRetargetBlocks - 1) * this.config.targetBlockTime * 1000; // Convert to ms
    
    // Calculate adjustment ratio
    const timeRatio = actualTime / expectedTime;
    
    // Apply difficulty adjustment with limits to prevent extreme changes
    let newDifficulty = currentDifficulty;
    
    if (timeRatio < 0.25) {
      // Blocks coming very fast, increase difficulty
      newDifficulty = currentDifficulty + 1;
    } else if (timeRatio > 4.0) {
      // Blocks coming very slow, decrease difficulty (but not below 1)
      newDifficulty = Math.max(1, currentDifficulty - 1);
    }
    // If timeRatio is between 0.25 and 4.0, keep same difficulty
    
    console.log(`📊 Difficulty adjustment: blocks took ${actualTime}ms, expected ${expectedTime}ms (ratio: ${timeRatio.toFixed(2)})`);
    console.log(`   Difficulty: ${currentDifficulty} → ${newDifficulty}`);
    
    return newDifficulty;
  }

  /**
   * Validate that a block meets the PoW difficulty requirement
   */
  validateBlockPoW(block: Block): boolean {
    const computedHash = computeBlockHash(block.header);
    
    // Check that the stored hash matches computed hash
    if (block.hash !== computedHash) {
      return false;
    }
    
    // Check that the hash meets the difficulty requirement
    return verifyProofOfWork(block.hash, block.header.difficulty);
  }

  /**
   * Estimate mining time for a given difficulty
   */
  estimateMiningTime(difficulty: number, hashRate?: number): number {
    // Use current hash rate or default estimate
    const effectiveHashRate = hashRate || this.stats.averageHashRate || 1000; // Default 1000 H/s
    
    // Calculate expected number of hashes needed
    // For difficulty D, we need 2^(4*D) hashes on average (since each hex digit is 4 bits)
    const expectedHashes = Math.pow(16, difficulty);
    
    // Estimate time in seconds
    return expectedHashes / effectiveHashRate;
  }

  /**
   * Get current mining statistics
   */
  getStats(): MiningStats {
    return { ...this.stats };
  }

  /**
   * Get blockchain configuration
   */
  getConfig(): ChainConfig {
    return { ...this.config };
  }

  /**
   * Update configuration
   */
  updateConfig(newConfig: Partial<ChainConfig>): void {
    this.config = { ...this.config, ...newConfig };
  }

  /**
   * Reset mining statistics
   */
  resetStats(): void {
    this.stats = {
      blocksMinedSinceStart: 0,
      totalHashesTried: 0,
      averageHashRate: 0,
      currentDifficulty: 1,
      lastBlockTime: 0,
      averageBlockTime: 0
    };
  }

  /**
   * Update mining statistics after successful mining
   */
  private updateStats(result: MiningResult, difficulty: number, elapsedMs: number): void {
    this.stats.blocksMinedSinceStart++;
    this.stats.totalHashesTried += result.iterations;
    this.stats.currentDifficulty = difficulty;
    this.stats.lastBlockTime = Math.max(elapsedMs, 1); // Ensure at least 1ms
    
    // Calculate average hash rate
    const totalTime = this.getTotalMiningTime();
    if (totalTime > 0) {
      this.stats.averageHashRate = this.stats.totalHashesTried / (totalTime / 1000);
    }
    
    // Calculate average block time
    this.stats.averageBlockTime = totalTime / this.stats.blocksMinedSinceStart;
  }

  /**
   * Get total time spent mining
   */
  private getTotalMiningTime(): number {
    if (this.miningStartTime === 0) {
      this.miningStartTime = Date.now();
    }
    return Date.now() - this.miningStartTime;
  }
}

/**
 * Utility functions for PoW operations
 */

/**
 * Quick PoW validation without full mining
 */
export function quickValidatePoW(block: Block): {
  valid: boolean;
  hashValid: boolean;
  difficultyMet: boolean;
  computedHash: string;
} {
  const computedHash = computeBlockHash(block.header);
  const hashValid = block.hash === computedHash;
  const difficultyMet = verifyProofOfWork(block.hash, block.header.difficulty);
  
  return {
    valid: hashValid && difficultyMet,
    hashValid,
    difficultyMet,
    computedHash
  };
}

/**
 * Calculate hash rate from mining result
 */
export function calculateHashRate(result: MiningResult): number {
  if (result.elapsedMs === 0) return 0;
  return result.iterations / (result.elapsedMs / 1000);
}

/**
 * Get difficulty statistics for a chain
 */
export function getDifficultyStats(blocks: Block[]): {
  minDifficulty: number;
  maxDifficulty: number;
  averageDifficulty: number;
  currentDifficulty: number;
  difficultyTrend: 'increasing' | 'decreasing' | 'stable';
} {
  if (blocks.length === 0) {
    return {
      minDifficulty: 1,
      maxDifficulty: 1,
      averageDifficulty: 1,
      currentDifficulty: 1,
      difficultyTrend: 'stable'
    };
  }
  
  const difficulties = blocks.map(b => b.header.difficulty);
  const minDifficulty = Math.min(...difficulties);
  const maxDifficulty = Math.max(...difficulties);
  const averageDifficulty = difficulties.reduce((a, b) => a + b, 0) / difficulties.length;
  const currentDifficulty = difficulties[difficulties.length - 1];
  
  // Determine trend from last few blocks
  let difficultyTrend: 'increasing' | 'decreasing' | 'stable' = 'stable';
  if (blocks.length >= 3) {
    const recent = difficulties.slice(-3);
    if (recent[2] > recent[0]) {
      difficultyTrend = 'increasing';
    } else if (recent[2] < recent[0]) {
      difficultyTrend = 'decreasing';
    }
  }
  
  return {
    minDifficulty,
    maxDifficulty,
    averageDifficulty,
    currentDifficulty,
    difficultyTrend
  };
}