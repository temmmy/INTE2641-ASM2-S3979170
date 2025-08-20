/**
 * Consensus Engine for Proof-of-Work blockchain
 * Manages mining, difficulty adjustment, and chain validation
 */

import { Block, Transaction, ChainConfig } from './Types';
import { Blockchain } from './Blockchain';
import { TransactionManager } from './TransactionManager';
import { PoWMiner, DEFAULT_CHAIN_CONFIG, getDifficultyStats, quickValidatePoW } from './Mining';
import { createCoinbaseTransaction } from './Block';

/**
 * Consensus validation result
 */
export interface ConsensusValidationResult {
  valid: boolean;
  errors: string[];
  chainValid: boolean;
  powValid: boolean;
  difficultyValid: boolean;
  blockStats: {
    totalBlocks: number;
    validPoWBlocks: number;
    difficultyRange: { min: number; max: number; current: number };
  };
}

/**
 * Mining candidate block information
 */
export interface MiningCandidate {
  index: number;
  prevHash: string;
  transactions: Transaction[];
  difficulty: number;
  timestamp: number;
}

/**
 * Consensus Engine - orchestrates PoW mining and validation
 */
export class ConsensusEngine {
  private blockchain: Blockchain;
  private txManager: TransactionManager;
  private miner: PoWMiner;
  private config: ChainConfig;
  private pendingTransactions: Transaction[] = [];

  constructor(
    blockchain?: Blockchain,
    txManager?: TransactionManager,
    config: ChainConfig = DEFAULT_CHAIN_CONFIG
  ) {
    this.blockchain = blockchain || new Blockchain();
    this.txManager = txManager || new TransactionManager();
    this.config = config;
    this.miner = new PoWMiner(config);

    // Initialize UTXO set from existing blockchain
    this.initializeUTXOSet();
  }

  /**
   * Get the blockchain instance
   */
  getBlockchain(): Blockchain {
    return this.blockchain;
  }

  /**
   * Get the transaction manager
   */
  getTransactionManager(): TransactionManager {
    return this.txManager;
  }

  /**
   * Get the miner instance
   */
  getMiner(): PoWMiner {
    return this.miner;
  }

  /**
   * Add a transaction to the pending pool
   */
  addTransaction(transaction: Transaction): { accepted: boolean; error?: string } {
    // Validate transaction before adding to pool
    const errors = this.txManager.validateTransaction(transaction);
    
    if (errors.length > 0) {
      return {
        accepted: false,
        error: `Transaction validation failed: ${errors[0].message}`
      };
    }

    // Check if transaction is already in pending pool
    const exists = this.pendingTransactions.some(tx => tx.id === transaction.id);
    if (exists) {
      return {
        accepted: false,
        error: 'Transaction already in pending pool'
      };
    }

    this.pendingTransactions.push(transaction);
    return { accepted: true };
  }

  /**
   * Get current pending transactions
   */
  getPendingTransactions(): Transaction[] {
    return [...this.pendingTransactions];
  }

  /**
   * Mine a new block with pending transactions
   */
  async mineBlock(minerAddress: string): Promise<{
    success: boolean;
    block?: Block;
    error?: string;
    miningStats?: any;
  }> {
    console.log(`🔨 Starting to mine new block for miner: ${minerAddress}`);
    
    try {
      // Prepare mining candidate
      const candidate = this.prepareMiningCandidate();
      
      console.log(`📋 Mining candidate prepared:`);
      console.log(`   Block index: ${candidate.index}`);
      console.log(`   Difficulty: ${candidate.difficulty}`);
      console.log(`   Transactions: ${candidate.transactions.length}`);
      console.log(`   Previous hash: ${candidate.prevHash.substring(0, 16)}...`);

      // Mine the block
      const { block, result } = await this.miner.mineBlock(
        candidate.index,
        candidate.prevHash,
        candidate.transactions,
        candidate.difficulty,
        candidate.timestamp,
        minerAddress
      );

      // Validate and add the mined block
      const addResult = this.addMinedBlock(block);
      
      if (!addResult.success) {
        return {
          success: false,
          error: addResult.error
        };
      }

      // Remove processed transactions from pending pool
      this.removePendingTransactions(candidate.transactions);

      console.log(`✅ Block #${block.header.index} successfully mined and added to chain`);
      
      return {
        success: true,
        block,
        miningStats: {
          ...result,
          hashRate: result.iterations / (result.elapsedMs / 1000),
          difficulty: candidate.difficulty
        }
      };

    } catch (error) {
      console.error(`❌ Mining failed:`, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown mining error'
      };
    }
  }

  /**
   * Validate the entire blockchain with consensus rules
   */
  validateConsensus(): ConsensusValidationResult {
    const errors: string[] = [];
    const blocks = this.blockchain.getBlocks();
    
    let validPoWBlocks = 0;
    let chainValid = true;
    let powValid = true;
    let difficultyValid = true;

    // 1. Validate chain integrity
    const chainErrors = this.blockchain.validateChain();
    if (chainErrors.length > 0) {
      chainValid = false;
      errors.push(...chainErrors.map(e => e.message));
    }

    // 2. Validate PoW for each block (skip genesis block which doesn't require PoW)
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      
      // Genesis block (index 0) doesn't require PoW validation
      if (block.header.index === 0) {
        validPoWBlocks++;
        continue;
      }
      
      const powValidation = quickValidatePoW(block);
      
      if (!powValidation.valid) {
        powValid = false;
        if (!powValidation.hashValid) {
          errors.push(`Block ${i}: Hash mismatch`);
        }
        if (!powValidation.difficultyMet) {
          errors.push(`Block ${i}: Does not meet difficulty requirement`);
        }
      } else {
        validPoWBlocks++;
      }
    }

    // 3. Validate difficulty progression
    if (blocks.length >= 2) {
      for (let i = 1; i < blocks.length; i++) {
        const currentBlock = blocks[i];
        const expectedDifficulty = this.calculateExpectedDifficulty(blocks.slice(0, i));
        
        if (currentBlock.header.difficulty !== expectedDifficulty) {
          difficultyValid = false;
          errors.push(`Block ${i}: Invalid difficulty ${currentBlock.header.difficulty}, expected ${expectedDifficulty}`);
        }
      }
    }

    const difficultyStats = getDifficultyStats(blocks);
    
    return {
      valid: errors.length === 0,
      errors,
      chainValid,
      powValid,
      difficultyValid,
      blockStats: {
        totalBlocks: blocks.length,
        validPoWBlocks,
        difficultyRange: {
          min: difficultyStats.minDifficulty,
          max: difficultyStats.maxDifficulty,
          current: difficultyStats.currentDifficulty
        }
      }
    };
  }

  /**
   * Get comprehensive consensus statistics
   */
  getConsensusStats(): {
    blockchain: any;
    mining: any;
    difficulty: any;
    transactions: any;
  } {
    const blocks = this.blockchain.getBlocks();
    const difficultyStats = getDifficultyStats(blocks);
    const miningStats = this.miner.getStats();
    
    return {
      blockchain: {
        length: blocks.length,
        isValid: this.blockchain.isValid(),
        latestBlockHash: this.blockchain.getLatestBlock().hash.substring(0, 16) + '...'
      },
      mining: {
        ...miningStats,
        estimatedTimeForNextBlock: this.miner.estimateMiningTime(difficultyStats.currentDifficulty)
      },
      difficulty: difficultyStats,
      transactions: {
        pending: this.pendingTransactions.length,
        totalProcessed: this.getTotalTransactionCount(),
        utxoSetSize: this.txManager.getUTXOSet().size()
      }
    };
  }

  /**
   * Prepare a candidate block for mining
   */
  private prepareMiningCandidate(): MiningCandidate {
    const latestBlock = this.blockchain.getLatestBlock();
    const nextIndex = latestBlock.header.index + 1;
    const prevHash = latestBlock.hash;
    const timestamp = Date.now();
    
    // Select transactions for the block (up to maxBlockSize)
    const selectedTransactions = this.selectTransactionsForBlock();
    
    // Calculate difficulty for next block
    const difficulty = this.calculateNextDifficulty();
    
    return {
      index: nextIndex,
      prevHash,
      transactions: selectedTransactions,
      difficulty,
      timestamp
    };
  }

  /**
   * Select transactions from pending pool for next block
   */
  private selectTransactionsForBlock(): Transaction[] {
    // Simple selection: take up to maxBlockSize transactions
    // In a real implementation, this would prioritize by fee
    return this.pendingTransactions.slice(0, this.config.maxBlockSize);
  }

  /**
   * Calculate difficulty for the next block
   */
  private calculateNextDifficulty(): number {
    const blocks = this.blockchain.getBlocks();
    const currentDifficulty = blocks[blocks.length - 1].header.difficulty;
    
    return this.miner.calculateNextDifficulty(blocks, currentDifficulty);
  }

  /**
   * Calculate expected difficulty for a given point in the chain
   */
  private calculateExpectedDifficulty(previousBlocks: Block[]): number {
    if (previousBlocks.length === 0) return 1;
    
    const currentDifficulty = previousBlocks[previousBlocks.length - 1].header.difficulty;
    return this.miner.calculateNextDifficulty(previousBlocks, currentDifficulty);
  }

  /**
   * Add a mined block to the blockchain
   */
  private addMinedBlock(block: Block): { success: boolean; error?: string } {
    // Validate PoW
    const powValidation = quickValidatePoW(block);
    if (!powValidation.valid) {
      return {
        success: false,
        error: `Block failed PoW validation: ${!powValidation.hashValid ? 'hash mismatch' : 'difficulty not met'}`
      };
    }

    // Add to blockchain
    const result = this.blockchain.addBlock(block);
    if (!result.isValid) {
      return {
        success: false,
        error: `Block validation failed: ${result.errors[0].message}`
      };
    }

    // Update UTXO set
    const txErrors = this.txManager.processBlock(block);
    if (txErrors.length > 0) {
      return {
        success: false,
        error: `Transaction processing failed: ${txErrors[0].message}`
      };
    }

    return { success: true };
  }

  /**
   * Remove transactions from pending pool
   */
  private removePendingTransactions(processedTransactions: Transaction[]): void {
    const processedIds = new Set(processedTransactions.map(tx => tx.id));
    this.pendingTransactions = this.pendingTransactions.filter(tx => !processedIds.has(tx.id));
  }

  /**
   * Initialize UTXO set from existing blockchain
   */
  private initializeUTXOSet(): void {
    const blocks = this.blockchain.getBlocks();
    for (const block of blocks) {
      this.txManager.processBlock(block);
    }
  }

  /**
   * Get total number of transactions processed
   */
  private getTotalTransactionCount(): number {
    const blocks = this.blockchain.getBlocks();
    return blocks.reduce((total, block) => total + block.transactions.length, 0);
  }

  /**
   * Reset the consensus engine state
   */
  reset(): void {
    this.pendingTransactions = [];
    this.miner.resetStats();
    // Note: We don't reset blockchain/txManager as they might be shared
  }
}