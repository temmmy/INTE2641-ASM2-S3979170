/**
 * Transaction Management with UTXO Model
 * Satisfies Requirement 3: Transaction Handling (6 points)
 * Enhanced with Requirement 5: Double-Spend Prevention (6 points)
 */

import { Transaction, TxIn, TxOut, UTXO, Hash, Address } from './Types';
import { computeTransactionId } from './Crypto';
import { Block } from './Types';
import { DoubleSpendPrevention, DoubleSpendDetectionResult } from './DoubleSpendPrevention';

/**
 * UTXO Set - tracks all unspent transaction outputs
 */
export class UTXOSet {
  private utxos: Map<string, UTXO> = new Map();

  /**
   * Add a UTXO to the set
   */
  add(utxo: UTXO): void {
    const key = `${utxo.txId}:${utxo.index}`;
    this.utxos.set(key, utxo);
  }

  /**
   * Remove a UTXO from the set (when spent)
   */
  remove(txId: Hash, index: number): boolean {
    const key = `${txId}:${index}`;
    return this.utxos.delete(key);
  }

  /**
   * Get a specific UTXO
   */
  get(txId: Hash, index: number): UTXO | undefined {
    const key = `${txId}:${index}`;
    return this.utxos.get(key);
  }

  /**
   * Check if a UTXO exists
   */
  has(txId: Hash, index: number): boolean {
    const key = `${txId}:${index}`;
    return this.utxos.has(key);
  }

  /**
   * Get all UTXOs for a specific address
   */
  getUTXOsForAddress(address: Address): UTXO[] {
    return Array.from(this.utxos.values()).filter(utxo => utxo.output.address === address);
  }

  /**
   * Calculate balance for an address
   */
  getBalance(address: Address): number {
    return this.getUTXOsForAddress(address)
      .reduce((total, utxo) => total + utxo.output.amount, 0);
  }

  /**
   * Get all UTXOs in the set
   */
  getAllUTXOs(): UTXO[] {
    return Array.from(this.utxos.values());
  }

  /**
   * Get total number of UTXOs
   */
  size(): number {
    return this.utxos.size;
  }

  /**
   * Clear all UTXOs
   */
  clear(): void {
    this.utxos.clear();
  }

  /**
   * Export UTXOs for persistence
   */
  export(): UTXO[] {
    return this.getAllUTXOs();
  }

  /**
   * Import UTXOs from persistence
   */
  import(utxos: UTXO[]): void {
    this.clear();
    utxos.forEach(utxo => this.add(utxo));
  }
}

/**
 * Transaction validation errors
 */
export interface TransactionValidationError {
  type: 'INVALID_INPUT' | 'INSUFFICIENT_FUNDS' | 'DOUBLE_SPEND' | 'INVALID_OUTPUT' | 'INVALID_SIGNATURE';
  message: string;
  txId?: Hash;
  inputIndex?: number;
}

/**
 * Transaction Manager - handles transaction validation and UTXO management
 */
export class TransactionManager {
  private utxoSet: UTXOSet;
  private doubleSpendPrevention: DoubleSpendPrevention;

  constructor() {
    this.utxoSet = new UTXOSet();
    this.doubleSpendPrevention = new DoubleSpendPrevention(this.utxoSet);
  }

  /**
   * Get the UTXO set
   */
  getUTXOSet(): UTXOSet {
    return this.utxoSet;
  }

  /**
   * Process a block, updating UTXO set
   */
  processBlock(block: Block): TransactionValidationError[] {
    const errors: TransactionValidationError[] = [];

    for (const tx of block.transactions) {
      const txErrors = this.processTransaction(tx, block.header.index);
      errors.push(...txErrors);
    }

    return errors;
  }

  /**
   * Process a single transaction
   */
  processTransaction(tx: Transaction, blockIndex: number): TransactionValidationError[] {
    const errors: TransactionValidationError[] = [];

    // Validate transaction structure
    const structureErrors = this.validateTransactionStructure(tx);
    errors.push(...structureErrors);

    if (errors.length > 0) {
      return errors; // Don't process if structure is invalid
    }

    // Handle coinbase transaction (no inputs)
    if (tx.inputs.length === 0) {
      // Add all outputs as new UTXOs
      tx.outputs.forEach((output, index) => {
        const utxo: UTXO = {
          txId: tx.id,
          index,
          output,
          blockIndex
        };
        this.utxoSet.add(utxo);
      });
      return errors;
    }

    // Validate and consume inputs
    let totalInput = 0;
    const inputsToRemove: Array<{ txId: Hash; index: number }> = [];

    for (let i = 0; i < tx.inputs.length; i++) {
      const input = tx.inputs[i];
      const utxo = this.utxoSet.get(input.txId, input.index);

      if (!utxo) {
        errors.push({
          type: 'INVALID_INPUT',
          message: `Input ${i} references non-existent UTXO: ${input.txId}:${input.index}`,
          txId: tx.id,
          inputIndex: i
        });
        continue;
      }

      totalInput += utxo.output.amount;
      inputsToRemove.push({ txId: input.txId, index: input.index });
    }

    // Calculate total output
    const totalOutput = tx.outputs.reduce((sum, output) => sum + output.amount, 0);

    // Validate that outputs don't exceed inputs
    if (totalOutput > totalInput) {
      errors.push({
        type: 'INSUFFICIENT_FUNDS',
        message: `Total output (${totalOutput}) exceeds total input (${totalInput})`,
        txId: tx.id
      });
      return errors; // Don't apply changes if invalid
    }

    // If validation passed, apply changes to UTXO set
    if (errors.length === 0) {
      // Remove consumed UTXOs
      inputsToRemove.forEach(({ txId, index }) => {
        this.utxoSet.remove(txId, index);
      });

      // Add new UTXOs
      tx.outputs.forEach((output, index) => {
        const utxo: UTXO = {
          txId: tx.id,
          index,
          output,
          blockIndex
        };
        this.utxoSet.add(utxo);
      });
    }

    return errors;
  }

  /**
   * Validate transaction structure
   */
  private validateTransactionStructure(tx: Transaction): TransactionValidationError[] {
    const errors: TransactionValidationError[] = [];

    // Check transaction ID
    if (!tx.id || typeof tx.id !== 'string') {
      errors.push({
        type: 'INVALID_INPUT',
        message: 'Transaction missing valid ID',
        txId: tx.id
      });
    }

    // Check inputs
    if (!Array.isArray(tx.inputs)) {
      errors.push({
        type: 'INVALID_INPUT',
        message: 'Transaction inputs must be an array',
        txId: tx.id
      });
    } else {
      tx.inputs.forEach((input, i) => {
        if (!input.txId || typeof input.txId !== 'string') {
          errors.push({
            type: 'INVALID_INPUT',
            message: `Input ${i}: invalid txId`,
            txId: tx.id,
            inputIndex: i
          });
        }
        if (typeof input.index !== 'number' || input.index < 0) {
          errors.push({
            type: 'INVALID_INPUT',
            message: `Input ${i}: invalid index`,
            txId: tx.id,
            inputIndex: i
          });
        }
      });
    }

    // Check outputs
    if (!Array.isArray(tx.outputs)) {
      errors.push({
        type: 'INVALID_OUTPUT',
        message: 'Transaction outputs must be an array',
        txId: tx.id
      });
    } else {
      if (tx.outputs.length === 0) {
        errors.push({
          type: 'INVALID_OUTPUT',
          message: 'Transaction must have at least one output',
          txId: tx.id
        });
      }

      tx.outputs.forEach((output, i) => {
        if (!output.address || typeof output.address !== 'string') {
          errors.push({
            type: 'INVALID_OUTPUT',
            message: `Output ${i}: invalid address`,
            txId: tx.id
          });
        }
        if (typeof output.amount !== 'number' || output.amount <= 0) {
          errors.push({
            type: 'INVALID_OUTPUT',
            message: `Output ${i}: invalid amount (must be positive number)`,
            txId: tx.id
          });
        }
      });
    }

    // Check timestamp
    if (typeof tx.timestamp !== 'number' || tx.timestamp < 0) {
      errors.push({
        type: 'INVALID_INPUT',
        message: 'Transaction must have valid timestamp',
        txId: tx.id
      });
    }

    return errors;
  }

  /**
   * Create a transaction spending UTXOs
   */
  createTransaction(
    fromAddress: Address,
    toAddress: Address,
    amount: number,
    changeAddress?: Address
  ): { transaction: Transaction | null; error?: string } {
    // Get available UTXOs for sender
    const availableUTXOs = this.utxoSet.getUTXOsForAddress(fromAddress);
    const totalAvailable = availableUTXOs.reduce((sum, utxo) => sum + utxo.output.amount, 0);

    if (totalAvailable < amount) {
      return {
        transaction: null,
        error: `Insufficient funds: have ${totalAvailable}, need ${amount}`
      };
    }

    // Select UTXOs to spend (simple greedy selection)
    const inputUTXOs: UTXO[] = [];
    let totalSelected = 0;

    for (const utxo of availableUTXOs) {
      inputUTXOs.push(utxo);
      totalSelected += utxo.output.amount;
      if (totalSelected >= amount) {
        break;
      }
    }

    // Create inputs
    const inputs: TxIn[] = inputUTXOs.map(utxo => ({
      txId: utxo.txId,
      index: utxo.index
    }));

    // Create outputs
    const outputs: TxOut[] = [
      { address: toAddress, amount }
    ];

    // Add change output if necessary
    const change = totalSelected - amount;
    if (change > 0) {
      const changeAddr = changeAddress || fromAddress;
      outputs.push({ address: changeAddr, amount: change });
    }

    // Create transaction
    const tx: Omit<Transaction, 'id'> = {
      inputs,
      outputs,
      timestamp: Date.now()
    };

    const id = computeTransactionId(tx);
    const transaction: Transaction = { ...tx, id };

    return { transaction };
  }

  /**
   * Validate a transaction against current UTXO set (without applying changes)
   */
  validateTransaction(tx: Transaction): TransactionValidationError[] {
    const errors: TransactionValidationError[] = [];

    // Validate structure
    const structureErrors = this.validateTransactionStructure(tx);
    errors.push(...structureErrors);

    if (errors.length > 0) {
      return errors;
    }

    // Skip validation for coinbase transactions
    if (tx.inputs.length === 0) {
      return errors;
    }

    // Validate inputs exist and are unspent
    let totalInput = 0;
    for (let i = 0; i < tx.inputs.length; i++) {
      const input = tx.inputs[i];
      const utxo = this.utxoSet.get(input.txId, input.index);

      if (!utxo) {
        errors.push({
          type: 'INVALID_INPUT',
          message: `Input ${i} references non-existent UTXO: ${input.txId}:${input.index}`,
          txId: tx.id,
          inputIndex: i
        });
      } else {
        totalInput += utxo.output.amount;
      }
    }

    // Validate outputs
    const totalOutput = tx.outputs.reduce((sum, output) => sum + output.amount, 0);
    if (totalOutput > totalInput) {
      errors.push({
        type: 'INSUFFICIENT_FUNDS',
        message: `Total output (${totalOutput}) exceeds total input (${totalInput})`,
        txId: tx.id
      });
    }

    return errors;
  }

  /**
   * Get balance for an address
   */
  getBalance(address: Address): number {
    return this.utxoSet.getBalance(address);
  }

  /**
   * Get all addresses with balances
   */
  getAllBalances(): Map<Address, number> {
    const balances = new Map<Address, number>();
    
    for (const utxo of this.utxoSet.getAllUTXOs()) {
      const current = balances.get(utxo.output.address) || 0;
      balances.set(utxo.output.address, current + utxo.output.amount);
    }
    
    return balances;
  }

  /**
   * Export state for persistence
   */
  export(): { utxos: UTXO[] } {
    return {
      utxos: this.utxoSet.export()
    };
  }

  /**
   * Import state from persistence
   */
  import(data: { utxos: UTXO[] }): void {
    this.utxoSet.import(data.utxos);
  }

  // ====================================
  // Double-Spend Prevention Methods (Requirement 5)
  // ====================================

  /**
   * Detect double-spend attempts for a transaction
   */
  detectDoubleSpend(transaction: Transaction): DoubleSpendDetectionResult {
    return this.doubleSpendPrevention.detectDoubleSpend(transaction);
  }

  /**
   * Add transaction to pending pool with double-spend protection
   */
  addTransactionToPendingPool(transaction: Transaction): { success: boolean; error?: string } {
    return this.doubleSpendPrevention.addToPendingPool(transaction);
  }

  /**
   * Remove transaction from pending pool
   */
  removeTransactionFromPendingPool(transactionId: string): void {
    this.doubleSpendPrevention.removeFromPendingPool(transactionId);
  }

  /**
   * Clear all pending transactions
   */
  clearPendingPool(): void {
    this.doubleSpendPrevention.clearPendingPool();
  }

  /**
   * Get conflicting pending transactions for given inputs
   */
  getConflictingPendingTransactions(inputs: { txId: string; index: number }[]): Transaction[] {
    return this.doubleSpendPrevention.getConflictingPendingTransactions(inputs);
  }

  /**
   * Analyze transaction conflicts in detail
   */
  analyzeTransactionConflicts(transaction: Transaction): {
    conflictAnalysis: string;
    preventionStrategy: string;
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  } {
    return this.doubleSpendPrevention.analyzeTransactionConflicts(transaction);
  }

  /**
   * Generate comprehensive double-spend prevention report
   */
  generateDoubleSpendReport(): {
    totalAttempts: number;
    attemptsByType: Record<string, number>;
    recentAttempts: any[];
    preventionEffectiveness: string;
    systemStatus: string;
  } {
    return this.doubleSpendPrevention.generatePreventionReport();
  }

  /**
   * Get double-spend attempt history
   */
  getDoubleSpendHistory(): any[] {
    return this.doubleSpendPrevention.getDoubleSpendHistory();
  }

  /**
   * Get current pending transactions
   */
  getPendingTransactions(): Transaction[] {
    return this.doubleSpendPrevention.getPendingTransactions();
  }

  /**
   * Validate enhanced transaction with double-spend checking
   */
  validateTransactionWithDoubleSpendCheck(tx: Transaction): {
    structuralErrors: TransactionValidationError[];
    doubleSpendResult: DoubleSpendDetectionResult;
    isValid: boolean;
  } {
    const structuralErrors = this.validateTransaction(tx);
    const doubleSpendResult = this.detectDoubleSpend(tx);
    
    return {
      structuralErrors,
      doubleSpendResult,
      isValid: structuralErrors.length === 0 && !doubleSpendResult.isDoubleSpend
    };
  }
}