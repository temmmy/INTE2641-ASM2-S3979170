/**
 * Global Ordering System (Requirement 6)
 * Ensures consistent transaction and block ordering across the blockchain network
 */

import { Block, Transaction, Hash } from './Types';
import { Blockchain } from './Blockchain';

/**
 * Transaction priority for ordering
 */
export interface TransactionPriority {
  transaction: Transaction;
  priority: number;
  timestamp: number;
  fees: number;
  size: number;
}

/**
 * Block ordering criteria
 */
export interface BlockOrderingCriteria {
  blockHeight: number;
  timestamp: number;
  difficulty: number;
  totalWork: number;
  prevHash: Hash;
}

/**
 * Ordering conflict resolution result
 */
export interface OrderingResolution {
  canonicalChain: Block[];
  orphanedBlocks: Block[];
  resolutionReason: string;
  conflictType: 'FORK' | 'REORG' | 'STALE_BLOCK' | 'NONE';
}

/**
 * Global ordering events for network synchronization
 */
export interface OrderingEvent {
  type: 'BLOCK_ADDED' | 'FORK_DETECTED' | 'REORG_COMPLETED' | 'TRANSACTION_ORDERED';
  blockHash?: Hash;
  blockHeight?: number;
  transactionId?: Hash;
  timestamp: number;
  details: string;
}

/**
 * Global Ordering Engine
 * Manages consistent ordering of transactions and blocks across the network
 */
export class GlobalOrdering {
  private blockchain: Blockchain;
  private pendingTransactions: Map<Hash, TransactionPriority> = new Map();
  private orphanBlocks: Map<Hash, Block> = new Map();
  private orderingEvents: OrderingEvent[] = [];
  private conflictResolutions: OrderingResolution[] = [];

  constructor(blockchain: Blockchain) {
    this.blockchain = blockchain;
  }

  /**
   * Add transaction to ordered pending pool
   * Transactions are ordered by priority: fees, timestamp, size
   */
  addTransactionToOrderedPool(transaction: Transaction, fees: number = 0): {
    success: boolean;
    position: number;
    error?: string;
  } {
    try {
      // Calculate transaction priority
      const priority = this.calculateTransactionPriority(transaction, fees);
      
      // Add to ordered pool
      const txPriority: TransactionPriority = {
        transaction,
        priority,
        timestamp: transaction.timestamp,
        fees,
        size: this.calculateTransactionSize(transaction)
      };

      this.pendingTransactions.set(transaction.id, txPriority);

      // Record ordering event
      this.recordOrderingEvent({
        type: 'TRANSACTION_ORDERED',
        transactionId: transaction.id,
        timestamp: Date.now(),
        details: `Transaction added to ordered pool with priority ${priority}`
      });

      // Calculate position in ordered list
      const orderedTxs = this.getOrderedPendingTransactions();
      const position = orderedTxs.findIndex(tx => tx.transaction.id === transaction.id) + 1;

      return {
        success: true,
        position
      };
    } catch (error) {
      return {
        success: false,
        position: -1,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  /**
   * Get transactions ordered by priority for block creation
   */
  getOrderedPendingTransactions(): TransactionPriority[] {
    const transactions = Array.from(this.pendingTransactions.values());
    
    // Sort by priority (highest first), then by timestamp (oldest first)
    return transactions.sort((a, b) => {
      if (a.priority !== b.priority) {
        return b.priority - a.priority; // Higher priority first
      }
      return a.timestamp - b.timestamp; // Older transactions first
    });
  }

  /**
   * Remove transactions from pending pool (when included in block)
   */
  removeTransactionsFromPool(transactionIds: Hash[]): void {
    transactionIds.forEach(id => {
      this.pendingTransactions.delete(id);
    });
  }

  /**
   * Add block to blockchain with ordering validation
   */
  addBlockWithOrdering(block: Block): {
    success: boolean;
    resolution?: OrderingResolution;
    error?: string;
  } {
    try {
      // Check if block creates a fork
      const currentTip = this.blockchain.getLatestBlock();
      const isMainChain = block.header.prevHash === currentTip.hash;

      if (isMainChain) {
        // Simple case: extending main chain
        const validationResult = this.blockchain.addBlock(block);
        if (validationResult.isValid) {
          this.recordOrderingEvent({
            type: 'BLOCK_ADDED',
            blockHash: block.hash,
            blockHeight: block.header.index,
            timestamp: Date.now(),
            details: `Block ${block.header.index} added to main chain`
          });

          // Remove included transactions from pending pool
          const txIds = block.transactions.map(tx => tx.id);
          this.removeTransactionsFromPool(txIds);

          return { success: true };
        } else {
          return {
            success: false,
            error: `Block validation failed: ${validationResult.errors.map(e => e.message).join(', ')}`
          };
        }
      } else {
        // Fork detected - handle ordering conflict
        return this.handleForkResolution(block);
      }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  /**
   * Handle fork resolution using longest chain rule with tie-breaking
   */
  private handleForkResolution(newBlock: Block): {
    success: boolean;
    resolution?: OrderingResolution;
    error?: string;
  } {
    try {
      // Check if block can form a valid fork (has known parent)
      const currentChain = this.blockchain.getBlocks();
      let forkIndex = -1;
      for (let i = currentChain.length - 1; i >= 0; i--) {
        if (currentChain[i].hash === newBlock.header.prevHash) {
          forkIndex = i;
          break;
        }
      }

      if (forkIndex === -1) {
        return {
          success: false,
          error: `Block references unknown parent hash: ${newBlock.header.prevHash}`
        };
      }

      // Record fork detection
      this.recordOrderingEvent({
        type: 'FORK_DETECTED',
        blockHash: newBlock.hash,
        blockHeight: newBlock.header.index,
        timestamp: Date.now(),
        details: `Fork detected at height ${newBlock.header.index}`
      });

      // Get current chain
      const currentWork = this.calculateChainWork(currentChain);

      // Simulate alternative chain with new block
      const alternativeChain = this.buildAlternativeChain(newBlock);
      const alternativeWork = this.calculateChainWork(alternativeChain);

      let resolution: OrderingResolution;

      if (alternativeWork > currentWork) {
        // Alternative chain has more work - reorganize
        resolution = this.performChainReorganization(currentChain, alternativeChain);
        
        this.recordOrderingEvent({
          type: 'REORG_COMPLETED',
          blockHash: newBlock.hash,
          blockHeight: newBlock.header.index,
          timestamp: Date.now(),
          details: `Chain reorganization completed, new chain has work: ${alternativeWork}`
        });
      } else if (alternativeWork === currentWork) {
        // Tie-breaking: use timestamp and hash
        const currentTip = currentChain[currentChain.length - 1];
        resolution = this.resolveTie(currentTip, newBlock, currentChain, alternativeChain);
      } else {
        // Current chain wins - add to orphan blocks
        this.orphanBlocks.set(newBlock.hash, newBlock);
        resolution = {
          canonicalChain: currentChain,
          orphanedBlocks: [newBlock],
          resolutionReason: `Current chain has more work (${currentWork} vs ${alternativeWork})`,
          conflictType: 'STALE_BLOCK'
        };
      }

      this.conflictResolutions.push(resolution);
      return { success: true, resolution };

    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Fork resolution failed'
      };
    }
  }

  /**
   * Build alternative chain starting from fork point
   */
  private buildAlternativeChain(newBlock: Block): Block[] {
    const currentChain = this.blockchain.getBlocks();
    
    // Try to find the fork point by looking for the parent block
    let forkIndex = -1;
    let parentHash = newBlock.header.prevHash;
    
    // First check if parent is in the main chain
    for (let i = currentChain.length - 1; i >= 0; i--) {
      if (currentChain[i].hash === parentHash) {
        forkIndex = i;
        break;
      }
    }
    
    // If parent not found in main chain, check orphan blocks
    if (forkIndex === -1) {
      const orphanParent = this.orphanBlocks.get(parentHash);
      if (orphanParent) {
        // Build chain backwards from orphan block
        const altChainBlocks = [newBlock];
        let currentOrphan = orphanParent;
        
        while (currentOrphan) {
          altChainBlocks.unshift(currentOrphan);
          
          // Find next parent in orphan blocks or main chain
          let foundParent = false;
          for (let i = currentChain.length - 1; i >= 0; i--) {
            if (currentChain[i].hash === currentOrphan.header.prevHash) {
              forkIndex = i;
              foundParent = true;
              break;
            }
          }
          
          if (foundParent) break;
          
          // Look for parent in orphan blocks
          const parentOrphan = this.orphanBlocks.get(currentOrphan.header.prevHash);
          if (parentOrphan) {
            currentOrphan = parentOrphan;
          } else {
            break; // No more parents in orphan blocks
          }
        }
        
        if (forkIndex !== -1) {
          const alternativeChain = currentChain.slice(0, forkIndex + 1);
          alternativeChain.push(...altChainBlocks);
          return alternativeChain;
        }
      }
    }

    if (forkIndex === -1) {
      throw new Error('Cannot find fork point for alternative chain');
    }

    // Build alternative chain from main chain fork point
    const alternativeChain = currentChain.slice(0, forkIndex + 1);
    alternativeChain.push(newBlock);
    
    return alternativeChain;
  }

  /**
   * Calculate total work for a chain (sum of difficulties)
   */
  private calculateChainWork(chain: Block[]): number {
    return chain.reduce((totalWork, block) => {
      return totalWork + block.header.difficulty;
    }, 0);
  }

  /**
   * Perform chain reorganization
   */
  private performChainReorganization(oldChain: Block[], newChain: Block[]): OrderingResolution {
    // Find common ancestor
    const commonAncestorIndex = this.findCommonAncestor(oldChain, newChain);
    
    // Blocks to orphan
    const orphanedBlocks = oldChain.slice(commonAncestorIndex + 1);
    
    // Set new canonical chain
    this.blockchain.setBlocks(newChain);
    
    // Re-add orphaned transactions to pending pool
    this.reprocessOrphanedTransactions(orphanedBlocks);

    return {
      canonicalChain: newChain,
      orphanedBlocks,
      resolutionReason: `Chain reorganization: new chain has more total work`,
      conflictType: 'REORG'
    };
  }

  /**
   * Resolve tie between chains with equal work
   */
  private resolveTie(currentTip: Block, newBlock: Block, currentChain: Block[], alternativeChain: Block[]): OrderingResolution {
    // Tie-breaking rules:
    // 1. Earlier timestamp wins
    // 2. If timestamps equal, lexicographically smaller hash wins
    
    let winner: 'current' | 'alternative';
    let reason: string;

    if (currentTip.header.timestamp !== newBlock.header.timestamp) {
      if (currentTip.header.timestamp < newBlock.header.timestamp) {
        winner = 'current';
        reason = 'Current chain tip has earlier timestamp';
      } else {
        winner = 'alternative';
        reason = 'Alternative chain tip has earlier timestamp';
      }
    } else {
      // Compare hashes lexicographically
      if (currentTip.hash < newBlock.hash) {
        winner = 'current';
        reason = 'Current chain tip has lexicographically smaller hash';
      } else {
        winner = 'alternative';
        reason = 'Alternative chain tip has lexicographically smaller hash';
      }
    }

    if (winner === 'alternative') {
      // Switch to alternative chain
      this.blockchain.setBlocks(alternativeChain);
      const orphanedBlocks = currentChain.slice(alternativeChain.length - 1);
      this.reprocessOrphanedTransactions(orphanedBlocks);
      
      return {
        canonicalChain: alternativeChain,
        orphanedBlocks,
        resolutionReason: reason,
        conflictType: 'FORK'
      };
    } else {
      // Keep current chain
      this.orphanBlocks.set(newBlock.hash, newBlock);
      
      return {
        canonicalChain: currentChain,
        orphanedBlocks: [newBlock],
        resolutionReason: reason,
        conflictType: 'STALE_BLOCK'
      };
    }
  }

  /**
   * Find common ancestor between two chains
   */
  private findCommonAncestor(chain1: Block[], chain2: Block[]): number {
    const minLength = Math.min(chain1.length, chain2.length);
    
    for (let i = 0; i < minLength; i++) {
      if (chain1[i].hash !== chain2[i].hash) {
        return i - 1;
      }
    }
    
    return minLength - 1;
  }

  /**
   * Re-add transactions from orphaned blocks to pending pool
   */
  private reprocessOrphanedTransactions(orphanedBlocks: Block[]): void {
    for (const block of orphanedBlocks) {
      for (const tx of block.transactions) {
        // Skip coinbase transactions
        if (tx.inputs.length === 0) continue;
        
        // Re-add to pending pool with normal priority
        this.addTransactionToOrderedPool(tx, 0);
      }
    }
  }

  /**
   * Calculate transaction priority for ordering
   */
  private calculateTransactionPriority(transaction: Transaction, fees: number): number {
    const basePoints = 1000;
    const feeWeight = 0.6; // 60% weight for fees
    const ageWeight = 0.3;  // 30% weight for age
    const sizeWeight = 0.1; // 10% weight for size (smaller is better)

    // Fee priority (higher fees = higher priority)
    const feeScore = fees * feeWeight;

    // Age priority (older transactions = higher priority)
    const age = Date.now() - transaction.timestamp;
    const ageScore = Math.min(age / 1000, 3600) * ageWeight; // Cap at 1 hour

    // Size priority (smaller transactions = higher priority)
    const size = this.calculateTransactionSize(transaction);
    const sizeScore = Math.max(0, (1000 - size) / 1000) * sizeWeight;

    return basePoints + feeScore + ageScore + sizeScore;
  }

  /**
   * Calculate transaction size for priority ordering
   */
  private calculateTransactionSize(transaction: Transaction): number {
    // Simplified size calculation based on inputs and outputs
    const inputSize = transaction.inputs.length * 150; // ~150 bytes per input
    const outputSize = transaction.outputs.length * 34; // ~34 bytes per output
    const baseSize = 10; // Base transaction overhead
    
    return baseSize + inputSize + outputSize;
  }

  /**
   * Record ordering event for audit trail
   */
  private recordOrderingEvent(event: OrderingEvent): void {
    this.orderingEvents.push(event);
    
    // Keep only last 1000 events to prevent memory bloat
    if (this.orderingEvents.length > 1000) {
      this.orderingEvents.splice(0, this.orderingEvents.length - 1000);
    }
  }

  /**
   * Get global ordering statistics
   */
  getOrderingStatistics(): {
    pendingTransactions: number;
    orphanBlocks: number;
    totalConflictResolutions: number;
    recentEvents: OrderingEvent[];
    averageTransactionPriority: number;
  } {
    const pendingTxs = Array.from(this.pendingTransactions.values());
    const averagePriority = pendingTxs.length > 0 
      ? pendingTxs.reduce((sum, tx) => sum + tx.priority, 0) / pendingTxs.length
      : 0;

    return {
      pendingTransactions: this.pendingTransactions.size,
      orphanBlocks: this.orphanBlocks.size,
      totalConflictResolutions: this.conflictResolutions.length,
      recentEvents: this.orderingEvents.slice(-10), // Last 10 events
      averageTransactionPriority: Math.round(averagePriority)
    };
  }

  /**
   * Get conflict resolution history
   */
  getConflictResolutionHistory(): OrderingResolution[] {
    return [...this.conflictResolutions];
  }

  /**
   * Get current pending transaction pool state
   */
  getPendingPoolState(): {
    totalTransactions: number;
    orderedTransactions: TransactionPriority[];
    totalFees: number;
    averageWaitTime: number;
  } {
    const orderedTxs = this.getOrderedPendingTransactions();
    const totalFees = orderedTxs.reduce((sum, tx) => sum + tx.fees, 0);
    const currentTime = Date.now();
    const averageWaitTime = orderedTxs.length > 0
      ? orderedTxs.reduce((sum, tx) => sum + (currentTime - tx.timestamp), 0) / orderedTxs.length
      : 0;

    return {
      totalTransactions: orderedTxs.length,
      orderedTransactions: orderedTxs,
      totalFees,
      averageWaitTime
    };
  }

  /**
   * Get orphan blocks
   */
  getOrphanBlocks(): Block[] {
    return Array.from(this.orphanBlocks.values());
  }

  /**
   * Clear orphan blocks (cleanup)
   */
  clearOrphanBlocks(): void {
    this.orphanBlocks.clear();
  }

  /**
   * Validate global ordering consistency
   */
  validateOrderingConsistency(): {
    isConsistent: boolean;
    issues: string[];
    recommendations: string[];
  } {
    const issues: string[] = [];
    const recommendations: string[] = [];

    // Check chain continuity
    const blocks = this.blockchain.getBlocks();
    for (let i = 1; i < blocks.length; i++) {
      if (blocks[i].header.prevHash !== blocks[i - 1].hash) {
        issues.push(`Chain discontinuity at block ${i}: expected ${blocks[i - 1].hash}, got ${blocks[i].header.prevHash}`);
      }
      
      if (blocks[i].header.timestamp < blocks[i - 1].header.timestamp) {
        issues.push(`Timestamp ordering violation at block ${i}: ${blocks[i].header.timestamp} < ${blocks[i - 1].header.timestamp}`);
      }
    }

    // Check pending transaction ordering
    const orderedTxs = this.getOrderedPendingTransactions();
    for (let i = 1; i < orderedTxs.length; i++) {
      if (orderedTxs[i].priority > orderedTxs[i - 1].priority) {
        issues.push(`Transaction priority ordering violation: transaction ${i} has higher priority than transaction ${i - 1}`);
      }
    }

    // Generate recommendations
    if (this.orphanBlocks.size > 10) {
      recommendations.push('Consider cleaning up orphan blocks to free memory');
    }
    
    if (this.pendingTransactions.size > 1000) {
      recommendations.push('Large pending pool detected - consider increasing block frequency or size');
    }

    return {
      isConsistent: issues.length === 0,
      issues,
      recommendations
    };
  }
}

/**
 * Utility functions for global ordering
 */

/**
 * Create a global ordering demonstration
 */
export function createGlobalOrderingDemo(): {
  title: string;
  steps: string[];
  outcome: string;
} {
  return {
    title: 'Global Ordering Demonstration',
    steps: [
      '1. Network receives multiple transactions with different priorities',
      '2. Transactions are ordered by: fees (60%), age (30%), size (10%)',
      '3. High-fee transaction TX_A gets priority 1',
      '4. Old low-fee transaction TX_B gets priority 2',
      '5. Recent large transaction TX_C gets priority 3',
      '6. Two miners find blocks simultaneously, creating a fork',
      '7. Chain A: work = 1000, Chain B: work = 1200',
      '8. Chain B has more work and becomes canonical',
      '9. Transactions from orphaned Chain A blocks return to pending pool',
      '10. Network maintains consistent global ordering'
    ],
    outcome: 'All nodes agree on transaction and block ordering'
  };
}

/**
 * Simulate network fork scenario
 */
export function simulateForkScenario(
  blockchain: Blockchain,
  forkBlock1: Block,
  forkBlock2: Block
): OrderingResolution {
  const globalOrdering = new GlobalOrdering(blockchain);
  
  // Add first competing block
  const result1 = globalOrdering.addBlockWithOrdering(forkBlock1);
  
  // Add second competing block (creates fork)
  const result2 = globalOrdering.addBlockWithOrdering(forkBlock2);
  
  return result2.resolution || {
    canonicalChain: blockchain.getBlocks(),
    orphanedBlocks: [],
    resolutionReason: 'No fork resolution needed',
    conflictType: 'NONE'
  };
}